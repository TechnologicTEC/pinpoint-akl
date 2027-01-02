-- Party lobbies: making, joining and changing them, and telling their members when to look again.
--
-- A broadcast says only that a lobby has a new version; each member then fetches the state they may
-- see. Every function that changes a lobby first locks its row, so that changes to one lobby run
-- one after the other. The lobby's lock always comes before any other row's.

-- Tables ----------------------------------------------------------------------------------------

-- One row per party. A closed lobby has no members and cannot be joined again. The two player ids
-- are not foreign keys: one statement may delete many players at once, and a key would fail when one
-- of them hands on a lobby whose maker has just gone. leave_before_delete below keeps the host right.
create table app.lobbies (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  host_id      uuid not null, -- a member; once closed, the last one out
  created_by   uuid not null, -- for the daily limit
  mode         text not null
    check (mode in ('classic', 'duel', 'team_duel', 'last_standing', 'survival')),
  map_id       int not null references app.maps (id),
  movement     text not null check (movement in ('move', 'nomove', 'nmpz')),
  time_limit_s int not null check (time_limit_s between 10 and 600),
  rounds       int not null check (rounds between 1 and 10),
  status       text not null default 'open' check (status in ('open', 'in_match', 'closed')),
  version      bigint not null default 1,
  match_id     uuid, -- the match being played or just over
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index lobbies_created_by_idx on app.lobbies (created_by, created_at);

-- Who is in each lobby. Joining is timed by the clock, not by the start of the transaction, so that
-- players who waited for the lobby's lock are in the order they got it. seen_at is when they last asked
-- for the lobby's state, which an open page does every 5 s; it is kept to within 15 s.
create table app.lobby_players (
  lobby_id         uuid not null references app.lobbies (id) on delete cascade,
  player_id        uuid not null references app.profiles (id) on delete cascade,
  team             int check (team in (1, 2)), -- team_duel lobbies only
  ready            boolean not null default false,
  joined_at        timestamptz not null default clock_timestamp(),
  seen_at          timestamptz not null default now(),
  last_reaction_at timestamptz,
  primary key (lobby_id, player_id)
);
create unique index lobby_players_player_key on app.lobby_players (player_id); -- one lobby a player

alter table app.lobbies enable row level security;
alter table app.lobby_players enable row level security;

revoke all on app.lobbies, app.lobby_players from public, anon, authenticated;

-- Modes and settings ----------------------------------------------------------------------------

-- How many players a mode takes and its usual round time. No row for an unknown mode.
create or replace function app.mode_limits(p_mode text)
returns table (min_players int, max_players int, default_limit_s int)
language sql
immutable
set search_path = ''
as $$
  select m.min_players, m.max_players, m.default_limit_s
  from (values
    ('classic', 2, 10, 90),
    ('duel', 2, 2, 60),
    ('team_duel', 2, 6, 60),
    ('last_standing', 3, 10, 60),
    ('survival', 3, 10, 60)
  ) as m (mode, min_players, max_players, default_limit_s)
  where m.mode = p_mode;
$$;
revoke execute on function app.mode_limits(text) from public, anon;

-- Check what a host chose, and return the id of the map. Rounds always have a time limit here, and
-- the map must be an official one that is online.
create or replace function app.check_lobby_choices(p_mode text, p_map_slug text, p_settings jsonb)
returns int
language plpgsql
stable
set search_path = ''
as $$
declare
  m app.maps;
begin
  if not exists (select from app.mode_limits(p_mode))
    or not app.valid_settings(p_settings)
    or p_settings ->> 'time_limit_s' is null then
    perform app.fail('invalid_settings');
  end if;
  select * into m from app.maps where slug = p_map_slug and kind = 'official';
  if not found then
    perform app.fail('unknown_map');
  end if;
  if m.location_count < 150 then
    perform app.fail('no_locations');
  end if;
  return m.id;
end;
$$;
revoke execute on function app.check_lobby_choices(text, text, jsonb) from public, anon;

-- Six characters for a lobby code, none of them easy to mistake for another.
create or replace function app.random_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, 6);
$$;
revoke execute on function app.random_code() from public, anon;

-- Broadcasts ------------------------------------------------------------------------------------

-- Give a lobby its next version and tell its members. realtime.send() only warns when it fails, so
-- the tests look for the messages it leaves.
create or replace function app.touch_lobby(p_lobby_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version bigint;
begin
  update app.lobbies
  set version = version + 1, updated_at = now()
  where id = p_lobby_id
  returning version into v_version;
  if found then
    perform realtime.send(
      jsonb_build_object('version', v_version), 'changed', 'lobby:' || p_lobby_id, true);
  end if;
end;
$$;
revoke execute on function app.touch_lobby(uuid) from public, anon;

-- Whether the caller may use a Realtime topic: only the one of the lobby they are in. The policies
-- below need it because players cannot read the table themselves.
create or replace function app.can_use_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select from app.lobby_players lp
    where lp.player_id = auth.uid() and p_topic = 'lobby:' || lp.lobby_id
  );
$$;
revoke execute on function app.can_use_topic(text) from public, anon;
grant execute on function app.can_use_topic(text) to authenticated;

-- Members may listen on their lobby's topic and show that they are present. They cannot broadcast.
do $$
begin
  drop policy if exists "members can listen to their lobby" on realtime.messages;
  create policy "members can listen to their lobby" on realtime.messages
    for select to authenticated
    using (app.can_use_topic(realtime.topic()));

  drop policy if exists "members can be present in their lobby" on realtime.messages;
  create policy "members can be present in their lobby" on realtime.messages
    for insert to authenticated
    with check (extension = 'presence' and app.can_use_topic(realtime.topic()));
end;
$$;

-- Membership ------------------------------------------------------------------------------------

-- A lobby the caller is in, locked until the transaction ends.
create or replace function app.member_lobby(p_lobby_id uuid)
returns app.lobbies
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  l app.lobbies;
begin
  select * into l from app.lobbies where id = p_lobby_id for update;
  if not exists (
    select from app.lobby_players lp where lp.lobby_id = l.id and lp.player_id = v_uid
  ) then
    perform app.fail('not_in_lobby');
  end if;
  return l;
end;
$$;
revoke execute on function app.member_lobby(uuid) from public, anon;

-- The lobby a player is in, or null. Until the transaction ends, the player's other requests to
-- move to a lobby wait. This lock comes before any lobby's, and nothing else takes it.
create or replace function app.lock_moves(p_player uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('lobby move ' || p_player, 0));
  return (select lp.lobby_id from app.lobby_players lp where lp.player_id = p_player);
end;
$$;
revoke execute on function app.lock_moves(uuid) from public, anon;

-- Put a player in a lobby. In a team_duel lobby they join the smaller team, or team 1 when the teams
-- are equal. The caller holds the lobby's lock.
create or replace function app.add_member(p_lobby_id uuid, p_player uuid)
returns void
language sql
set search_path = ''
as $$
  insert into app.lobby_players (lobby_id, player_id, team)
  select l.id, p_player, case when l.mode = 'team_duel' then (
    select case when count(*) filter (where lp.team = 1) <= count(*) filter (where lp.team = 2)
      then 1 else 2 end
    from app.lobby_players lp
    where lp.lobby_id = l.id
  ) end
  from app.lobbies l
  where l.id = p_lobby_id;
$$;
revoke execute on function app.add_member(uuid, uuid) from public, anon;

-- Take a player out of a lobby, if they are in it. A host passes the lobby on to the member who has
-- been there longest; the last one out closes it.
create or replace function app.remove_member(p_lobby_id uuid, p_player uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_longest uuid;
begin
  perform from app.lobbies l where l.id = p_lobby_id for update;
  delete from app.lobby_players where lobby_id = p_lobby_id and player_id = p_player;
  if not found then
    return;
  end if;

  select lp.player_id into v_longest
  from app.lobby_players lp
  where lp.lobby_id = p_lobby_id
  order by lp.joined_at, lp.player_id
  limit 1;
  if found then
    update app.lobbies set host_id = v_longest where id = p_lobby_id and host_id = p_player;
  else
    update app.lobbies set status = 'closed' where id = p_lobby_id;
  end if;
  perform app.touch_lobby(p_lobby_id);
end;
$$;
revoke execute on function app.remove_member(uuid, uuid) from public, anon;

-- Take a player out of their lobby before their profile goes, as deleting an account does not call
-- leave_lobby. Left to the foreign key, the lobby would keep a host who is gone.
create or replace function app.leave_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.remove_member(lp.lobby_id, old.id)
  from app.lobby_players lp
  where lp.player_id = old.id;
  return old;
end;
$$;
revoke execute on function app.leave_before_delete() from public, anon;

create or replace trigger leave_before_delete
  before delete on app.profiles
  for each row execute function app.leave_before_delete();

-- Whether the host has closed the page without leaving: nothing heard from it for 90 s. A browser lets
-- a page in the background ask only once a minute. Another member may take their place then.
create or replace function app.host_away(l app.lobbies)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select from app.lobby_players lp
    where lp.lobby_id = l.id and lp.player_id = l.host_id
      and lp.seen_at < now() - interval '90 seconds'
  );
$$;
revoke execute on function app.host_away(app.lobbies) from public, anon;

-- JSON shapes -----------------------------------------------------------------------------------

-- A lobby and its members, longest-present first, as the caller sees them. There are no matches yet,
-- so match is always null.
create or replace function app.state_json(p_lobby_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'lobby', jsonb_build_object(
      'id', l.id,
      'code', l.code,
      'host_id', l.host_id,
      'mode', l.mode,
      'map', (select app.map_json(m) from app.maps m where m.id = l.map_id),
      'settings', jsonb_build_object(
        'movement', l.movement, 'time_limit_s', l.time_limit_s, 'rounds', l.rounds),
      'status', l.status,
      'version', l.version,
      'host_away', app.host_away(l)
    ),
    'members', (
      select jsonb_agg(jsonb_build_object(
        'player_id', p.id,
        'nickname', p.nickname,
        'level', app.level_for(p.xp),
        'team', lp.team,
        'ready', lp.ready,
        'is_host', p.id = l.host_id,
        'is_me', p.id = app.uid(),
        'joined_at', lp.joined_at
      ) order by lp.joined_at, lp.player_id)
      from app.lobby_players lp
      join app.profiles p on p.id = lp.player_id
      where lp.lobby_id = l.id
    ),
    'match', null,
    'server_now', now()
  )
  from app.lobbies l
  where l.id = p_lobby_id;
$$;
revoke execute on function app.state_json(uuid) from public, anon;

-- Rules behind the API --------------------------------------------------------------------------

-- Open a lobby with the caller as its host, and take them out of any other. At most 20 lobbies in
-- any 24 hours per player.
create or replace function app.create_lobby(p_mode text, p_map_slug text, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_map_id int := app.check_lobby_choices(p_mode, p_map_slug, p_settings);
  v_old uuid := app.lock_moves(v_uid);
  v_lobby_id uuid;
begin
  if (
    select count(*) from app.lobbies l
    where l.created_by = v_uid and l.created_at > now() - interval '24 hours'
  ) >= 20 then
    perform app.fail('rate_limited');
  end if;
  perform app.remove_member(v_old, v_uid);

  -- A code that is taken already tries another. Version 0 becomes 1 with the first broadcast.
  loop
    insert into app.lobbies (
      code, host_id, created_by, mode, map_id, movement, time_limit_s, rounds, version)
    values (
      app.random_code(), v_uid, v_uid, p_mode, v_map_id, p_settings ->> 'movement',
      (p_settings ->> 'time_limit_s')::numeric::int, (p_settings ->> 'rounds')::numeric::int, 0)
    on conflict (code) do nothing
    returning id into v_lobby_id;
    exit when found;
  end loop;
  perform app.add_member(v_lobby_id, v_uid);
  perform app.touch_lobby(v_lobby_id);
  return app.state_json(v_lobby_id);
end;
$$;
revoke execute on function app.create_lobby(text, text, jsonb) from public, anon;
grant execute on function app.create_lobby(text, text, jsonb) to authenticated;

-- Join the lobby with this code, and leave any other. For a member it only returns the state, which
-- is how a reloaded page finds its way back. Joining while a match runs is allowed.
create or replace function app.join_lobby(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_old uuid := app.lock_moves(v_uid);
  v_lobby_id uuid;
begin
  select l.id into v_lobby_id from app.lobbies l where l.code = upper(p_code);
  if v_lobby_id = v_old then
    return app.state_json(v_lobby_id);
  end if;

  -- Lock both lobbies in one order, so that two players who swap lobbies cannot block each other.
  perform from app.lobbies l where l.id in (v_lobby_id, v_old) order by l.id for update;
  if not exists (select from app.lobbies l where l.id = v_lobby_id and l.status <> 'closed') then
    perform app.fail('unknown_lobby');
  end if;
  if (select count(*) from app.lobby_players lp where lp.lobby_id = v_lobby_id) >= 10 then
    perform app.fail('lobby_full');
  end if;
  perform app.remove_member(v_old, v_uid);
  perform app.add_member(v_lobby_id, v_uid);
  perform app.touch_lobby(v_lobby_id);
  return app.state_json(v_lobby_id);
end;
$$;
revoke execute on function app.join_lobby(text) from public, anon;
grant execute on function app.join_lobby(text) to authenticated;

-- Leave a lobby.
create or replace function app.leave_lobby(p_lobby_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.member_lobby(p_lobby_id);
  perform app.remove_member(p_lobby_id, app.uid());
  return true;
end;
$$;
revoke execute on function app.leave_lobby(uuid) from public, anon;
grant execute on function app.leave_lobby(uuid) to authenticated;

-- Change the mode, map and settings: the host only, and not while a match runs. Changing the mode to
-- team_duel deals the members into teams 1 and 2 in turn; changing it to another clears the teams.
create or replace function app.update_lobby(
  p_lobby_id uuid, p_mode text, p_map_slug text, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
  v_map_id int;
begin
  if l.host_id <> app.uid() then
    perform app.fail('not_host');
  end if;
  if l.status <> 'open' then
    perform app.fail('match_running');
  end if;
  v_map_id := app.check_lobby_choices(p_mode, p_map_slug, p_settings);

  update app.lobbies
  set mode = p_mode,
      map_id = v_map_id,
      movement = p_settings ->> 'movement',
      time_limit_s = (p_settings ->> 'time_limit_s')::numeric::int,
      rounds = (p_settings ->> 'rounds')::numeric::int
  where id = l.id;
  if p_mode <> l.mode then
    update app.lobby_players lp
    set team = case when p_mode = 'team_duel' then 1 + (seat.no - 1) % 2 end
    from (
      select player_id, row_number() over (order by joined_at, player_id) as no
      from app.lobby_players
      where lobby_id = l.id
    ) seat
    where lp.lobby_id = l.id and lp.player_id = seat.player_id;
  end if;
  perform app.touch_lobby(l.id);
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.update_lobby(uuid, text, text, jsonb) from public, anon;
grant execute on function app.update_lobby(uuid, text, text, jsonb) to authenticated;

-- Say whether the caller is ready. Only for the others to see: the host may start regardless.
create or replace function app.set_ready(p_lobby_id uuid, p_ready boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
begin
  update app.lobby_players
  set ready = coalesce(p_ready, false)
  where lobby_id = l.id and player_id = app.uid();
  perform app.touch_lobby(l.id);
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.set_ready(uuid, boolean) from public, anon;
grant execute on function app.set_ready(uuid, boolean) to authenticated;

-- Move the caller to team 1 or 2 of a team_duel lobby, unless a match is running.
create or replace function app.set_team(p_lobby_id uuid, p_team int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
begin
  if l.status <> 'open' then
    perform app.fail('match_running');
  end if;
  if l.mode <> 'team_duel' or p_team is null or p_team not in (1, 2) then
    perform app.fail('bad_teams');
  end if;
  update app.lobby_players
  set team = p_team
  where lobby_id = l.id and player_id = app.uid();
  perform app.touch_lobby(l.id);
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.set_team(uuid, int) from public, anon;
grant execute on function app.set_team(uuid, int) to authenticated;

-- Take the place of a host who is away. A host who is there keeps it. For the host it only returns the
-- state.
create or replace function app.claim_host(p_lobby_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
begin
  if l.host_id <> app.uid() then
    if not app.host_away(l) then
      perform app.fail('not_host');
    end if;
    update app.lobbies set host_id = app.uid() where id = l.id;
    -- The press shows that the new host is here, whenever their page last asked.
    update app.lobby_players
    set seen_at = now()
    where lobby_id = l.id and player_id = app.uid();
    perform app.touch_lobby(l.id);
  end if;
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.claim_host(uuid) from public, anon;
grant execute on function app.claim_host(uuid) to authenticated;

-- A lobby as it is now, for its members. It notes that the caller is there, and changes nothing else
-- and waits for no lock on the lobby.
create or replace function app.get_lobby_state(p_lobby_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
begin
  if not exists (
    select from app.lobby_players lp where lp.lobby_id = p_lobby_id and lp.player_id = v_uid
  ) then
    perform app.fail('not_in_lobby');
  end if;
  update app.lobby_players
  set seen_at = now()
  where lobby_id = p_lobby_id and player_id = v_uid and seen_at < now() - interval '15 seconds';
  return app.state_json(p_lobby_id);
end;
$$;
revoke execute on function app.get_lobby_state(uuid) from public, anon;
grant execute on function app.get_lobby_state(uuid) to authenticated;

-- Show a reaction to the lobby: at most one every 2 s per player. It is not kept, so the lobby's
-- version stays as it is.
create or replace function app.send_reaction(p_lobby_id uuid, p_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  l app.lobbies := app.member_lobby(p_lobby_id);
begin
  if p_kind is null or p_kind not in ('wave', 'gg', 'wow', 'ha', 'hmm', 'ouch') then
    perform app.fail('invalid_settings');
  end if;
  update app.lobby_players
  set last_reaction_at = now()
  where lobby_id = l.id and player_id = v_uid
    and (last_reaction_at is null or last_reaction_at <= now() - interval '2 seconds');
  if not found then
    perform app.fail('rate_limited');
  end if;
  perform realtime.send(
    jsonb_build_object('player_id', v_uid, 'kind', p_kind), 'reaction', 'lobby:' || l.id, true);
  return true;
end;
$$;
revoke execute on function app.send_reaction(uuid, text) from public, anon;
grant execute on function app.send_reaction(uuid, text) to authenticated;

-- API -------------------------------------------------------------------------------------------

create or replace function public.create_lobby(p_mode text, p_map_slug text, p_settings jsonb)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.create_lobby(p_mode, p_map_slug, p_settings) $$;
revoke execute on function public.create_lobby(text, text, jsonb) from public, anon;
grant execute on function public.create_lobby(text, text, jsonb) to authenticated;

create or replace function public.join_lobby(p_code text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.join_lobby(p_code) $$;
revoke execute on function public.join_lobby(text) from public, anon;
grant execute on function public.join_lobby(text) to authenticated;

create or replace function public.leave_lobby(p_lobby_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select app.leave_lobby(p_lobby_id) $$;
revoke execute on function public.leave_lobby(uuid) from public, anon;
grant execute on function public.leave_lobby(uuid) to authenticated;

create or replace function public.update_lobby(
  p_lobby_id uuid, p_mode text, p_map_slug text, p_settings jsonb)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.update_lobby(p_lobby_id, p_mode, p_map_slug, p_settings) $$;
revoke execute on function public.update_lobby(uuid, text, text, jsonb) from public, anon;
grant execute on function public.update_lobby(uuid, text, text, jsonb) to authenticated;

create or replace function public.set_ready(p_lobby_id uuid, p_ready boolean)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.set_ready(p_lobby_id, p_ready) $$;
revoke execute on function public.set_ready(uuid, boolean) from public, anon;
grant execute on function public.set_ready(uuid, boolean) to authenticated;

create or replace function public.set_team(p_lobby_id uuid, p_team int)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.set_team(p_lobby_id, p_team) $$;
revoke execute on function public.set_team(uuid, int) from public, anon;
grant execute on function public.set_team(uuid, int) to authenticated;

create or replace function public.claim_host(p_lobby_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.claim_host(p_lobby_id) $$;
revoke execute on function public.claim_host(uuid) from public, anon;
grant execute on function public.claim_host(uuid) to authenticated;

create or replace function public.get_lobby_state(p_lobby_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.get_lobby_state(p_lobby_id) $$;
revoke execute on function public.get_lobby_state(uuid) from public, anon;
grant execute on function public.get_lobby_state(uuid) to authenticated;

create or replace function public.send_reaction(p_lobby_id uuid, p_kind text)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select app.send_reaction(p_lobby_id, p_kind) $$;
revoke execute on function public.send_reaction(uuid, text) from public, anon;
grant execute on function public.send_reaction(uuid, text) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
