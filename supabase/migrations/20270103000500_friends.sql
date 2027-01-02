-- Friends, invitations to a party, and the inbox that shows what is waiting.
--
-- Two players have at most one row in app.friendships, whoever asked. Nobody is told that they were
-- declined: to the sender the request goes on waiting, and asking again looks the same and reaches
-- nobody. Only the one who declined can change that, by asking.
--
-- A player's pages are told to look again through the topic player:<id>, as the ranked queue does.

-- Tables ----------------------------------------------------------------------------------------

-- Who asked whom, and what came of it. answered_at is when a request was accepted, or when the sender
-- took back one that had been declined. A declined request with no answered_at still waits as far as
-- its sender can see.
create table app.friendships (
  requester   uuid not null references app.profiles (id) on delete cascade,
  addressee   uuid not null references app.profiles (id) on delete cascade,
  status      text not null check (status in ('pending', 'accepted', 'declined')),
  created_at  timestamptz not null default now(),
  answered_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index friendships_pair_key
  on app.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee_idx on app.friendships (addressee);

-- One row per request, for the daily limit. Taking a request back leaves its row here.
create table app.friend_asks (
  id        bigint generated always as identity primary key,
  player_id uuid not null references app.profiles (id) on delete cascade,
  asked_at  timestamptz not null default now()
);
create index friend_asks_player_idx on app.friend_asks (player_id, asked_at);

-- The latest invitation of each player to each party. One that has ended stays until its party is
-- deleted, because the limit on inviting somebody again counts it.
create table app.lobby_invites (
  lobby_id uuid not null references app.lobbies (id) on delete cascade,
  from_id  uuid not null references app.profiles (id) on delete cascade,
  to_id    uuid not null references app.profiles (id) on delete cascade,
  sent_at  timestamptz not null,
  ended    boolean not null default false, -- dismissed, or the sender left, or the friend joined
  primary key (lobby_id, to_id)
);
create index lobby_invites_to_idx on app.lobby_invites (to_id);
create index lobby_invites_from_idx on app.lobby_invites (from_id);

alter table app.friendships enable row level security;
alter table app.friend_asks enable row level security;
alter table app.lobby_invites enable row level security;

revoke all on app.friendships, app.friend_asks, app.lobby_invites from public, anon, authenticated;

-- Counts and JSON shapes ------------------------------------------------------------------------

create or replace function app.count_friends(p_player uuid)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int
  from app.friendships f
  where f.status = 'accepted' and (f.requester = p_player or f.addressee = p_player);
$$;
revoke execute on function app.count_friends(uuid) from public, anon;

-- How many requests wait for a player's answer.
create or replace function app.count_requests(p_player uuid)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int
  from app.friendships f
  where f.status = 'pending' and f.addressee = p_player;
$$;
revoke execute on function app.count_requests(uuid) from public, anon;

-- A player's friends by name, and the requests to them and from them, newest first.
create or replace function app.friends_json(p_player uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'friends', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'player_id', p.id,
        'nickname', p.nickname,
        'level', app.level_for(p.xp),
        'rating', p.rating,
        'division', app.division_for(p.rating)
      ) order by lower(p.nickname)), '[]')
      from app.friendships f
      join app.profiles p
        on p.id = case when f.requester = p_player then f.addressee else f.requester end
      where f.status = 'accepted' and (f.requester = p_player or f.addressee = p_player)
    ),
    'incoming', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'player_id', p.id,
        'nickname', p.nickname,
        'level', app.level_for(p.xp),
        'asked_at', f.created_at
      ) order by f.created_at desc, p.id), '[]')
      from app.friendships f
      join app.profiles p on p.id = f.requester
      where f.addressee = p_player and f.status = 'pending'
    ),
    'outgoing', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'player_id', p.id,
        'nickname', p.nickname,
        'asked_at', f.created_at
      ) order by f.created_at desc, p.id), '[]')
      from app.friendships f
      join app.profiles p on p.id = f.addressee
      where f.requester = p_player and f.status <> 'accepted' and f.answered_at is null
    )
  );
$$;
revoke execute on function app.friends_json(uuid) from public, anon;

-- What waits for a player: how many requests, and the invitations of the last 10 minutes that still
-- stand, newest first.
create or replace function app.inbox_json(p_player uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'requests', app.count_requests(p_player),
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'code', l.code,
        'from', jsonb_build_object('player_id', p.id, 'nickname', p.nickname),
        'mode', l.mode,
        'map_name', m.name,
        'sent_at', i.sent_at
      ) order by i.sent_at desc, l.id), '[]')
      from app.lobby_invites i
      join app.lobbies l on l.id = i.lobby_id
      join app.maps m on m.id = l.map_id
      join app.profiles p on p.id = i.from_id
      where i.to_id = p_player and not i.ended and l.status <> 'closed'
        and i.sent_at > now() - interval '10 minutes'
    )
  );
$$;
revoke execute on function app.inbox_json(uuid) from public, anon;

-- A profile as `viewer` may see it, or null when there is none with that id. Now with what the two are
-- to each other; and, for the player alone, whether they are a guest and how many friends and waiting
-- requests they have.
create or replace function app.profile_json(profile_id uuid, viewer uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'nickname', p.nickname,
    'avatar', p.avatar,
    'xp', p.xp,
    'level', app.level_for(p.xp),
    'rating', p.rating,
    'division', app.division_for(p.rating),
    'best_streak', p.best_streak,
    'daily_streak', case
      when p.daily_last >= (now() at time zone 'Pacific/Auckland')::date - 1 then p.daily_streak
      else 0 -- missed a day
    end,
    'games_played', played.games,
    'best_score', played.best_score,
    'badges', (
      select jsonb_agg(jsonb_build_object(
        'slug', b.slug,
        'name', b.name,
        'description', b.description,
        'awarded_at', pb.awarded_at
      ) order by b.sort)
      from app.badges b
      left join app.profile_badges pb on pb.badge_slug = b.slug and pb.profile_id = p.id
    ),
    'medals', (
      select jsonb_build_object(
        'gold', count(*) filter (where held.medal = 'gold'),
        'silver', count(*) filter (where held.medal = 'silver'),
        'bronze', count(*) filter (where held.medal = 'bronze'))
      from (
        select app.medal_for(e.best_score) as medal
        from app.explorer_progress e
        where e.player_id = p.id
      ) held
    ),
    'is_me', p.id is not distinct from viewer,
    'is_admin', p.is_admin and p.id is not distinct from viewer,
    'created_at', p.created_at,
    'friendship', case when p.id is distinct from viewer and viewer is not null then
      coalesce((
        select case
          when f.status = 'accepted' then 'friend'
          when f.requester = viewer and f.answered_at is null then 'asked'
          when f.addressee = viewer and f.status = 'pending' then 'asked_me'
        end
        from app.friendships f
        where (f.requester, f.addressee) in ((viewer, p.id), (p.id, viewer))
      ), 'none')
    end,
    'is_guest', case when p.id = viewer then (
      select u.is_anonymous from auth.users u where u.id = p.id
    ) end,
    'friends', case when p.id = viewer then app.count_friends(p.id) end,
    'friend_requests', case when p.id = viewer then app.count_requests(p.id) end
  )
  from app.profiles p
  cross join lateral (
    select
      count(*) as games,
      coalesce(max(g.total_score) filter (
        where g.mode = 'classic' and g.rounds = 5 and m.kind = 'official'), 0) as best_score
    from app.games g
    join app.maps m on m.id = g.map_id
    where g.player_id = p.id and g.status = 'finished'
  ) played
  where p.id = profile_json.profile_id;
$$;
revoke execute on function app.profile_json(uuid, uuid) from public, anon;

-- Parties ---------------------------------------------------------------------------------------

-- Put a player in a lobby, and take them off the ranked queue; an invitation to it has done its work.
-- In a team_duel lobby they join the smaller team, or team 1 when the teams are equal. The caller holds
-- the lobby's lock and the player's lock_moves.
create or replace function app.add_member(p_lobby_id uuid, p_player uuid)
returns void
language sql
set search_path = ''
as $$
  delete from app.ranked_queue where player_id = p_player;
  update app.lobby_invites set ended = true where lobby_id = p_lobby_id and to_id = p_player;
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

-- Take a player out of a lobby and its running match, if they are in it. The invitations they sent to
-- it end, and the pages that show one are told. A host passes the lobby on to the member who has been
-- there longest; the last one out closes it.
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
  perform app.leave_match(p_lobby_id, p_player);
  perform app.tell_player(i.to_id, 'inbox')
  from app.lobby_invites i
  where i.lobby_id = p_lobby_id and i.from_id = p_player and not i.ended;
  update app.lobby_invites set ended = true where lobby_id = p_lobby_id and from_id = p_player;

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

-- Friends ---------------------------------------------------------------------------------------

-- What is between two players, whoever asked; all null when there is nothing. Both profiles stay locked
-- until the transaction ends, so that changes between the two, and to either one's number of friends
-- or requests, run one after the other.
create or replace function app.lock_friendship(p_one uuid, p_two uuid)
returns app.friendships
language plpgsql
set search_path = ''
as $$
declare
  f app.friendships;
begin
  perform from app.profiles p where p.id in (p_one, p_two) order by p.id for no key update;
  select * into f
  from app.friendships
  where (requester, addressee) in ((p_one, p_two), (p_two, p_one));
  return f;
end;
$$;
revoke execute on function app.lock_friendship(uuid, uuid) from public, anon;

-- Make two players friends and tell the one who asked. Each may have 100. The caller holds both
-- profiles' locks.
create or replace function app.accept_friend(f app.friendships)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if app.count_friends(f.requester) >= 100 or app.count_friends(f.addressee) >= 100 then
    perform app.fail('too_many_friends');
  end if;
  update app.friendships
  set status = 'accepted', answered_at = now()
  where requester = f.requester and addressee = f.addressee;
  perform app.tell_player(f.requester, 'inbox');
end;
$$;
revoke execute on function app.accept_friend(app.friendships) from public, anon;

-- Rules behind the API --------------------------------------------------------------------------

-- Ask the player with this nickname, in any case, to be friends: at most 20 in any 24 hours. Somebody
-- whose own request to the caller waits becomes a friend at once, and so does one whose request the
-- caller declined, unless they have taken it back.
create or replace function app.friend_request(p_nickname text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_other uuid;
  f app.friendships;
begin
  select p.id into v_other
  from app.profiles p
  where lower(p.nickname) = lower(normalize(p_nickname, nfc)) and p.id <> v_uid;
  f := app.lock_friendship(v_uid, v_other);
  -- They may have gone while this waited for the lock.
  if not exists (select from app.profiles p where p.id = v_other) then
    perform app.fail('unknown_player');
  end if;

  if f.status = 'accepted' or (f.requester = v_uid and f.answered_at is null) then
    return app.friends_json(v_uid); -- friends, or asked already
  end if;
  if f.requester = v_other and f.answered_at is null then
    perform app.accept_friend(f);
    return app.friends_json(v_uid);
  end if;

  if app.count_friends(v_uid) >= 100 then
    perform app.fail('too_many_friends');
  end if;
  delete from app.friend_asks
  where player_id = v_uid and asked_at <= now() - interval '24 hours';
  if (select count(*) from app.friend_asks a where a.player_id = v_uid) >= 20 then
    perform app.fail('rate_limited');
  end if;
  insert into app.friend_asks (player_id) values (v_uid);

  if f.requester = v_uid then
    -- They declined the caller once. It waits again, as far as the caller can see.
    update app.friendships
    set created_at = now(), answered_at = null
    where requester = v_uid and addressee = v_other;
    return app.friends_json(v_uid);
  end if;
  -- What may be left is a request that the caller declined and its sender took back.
  delete from app.friendships where requester = v_other and addressee = v_uid;
  insert into app.friendships (requester, addressee, status) values (v_uid, v_other, 'pending');
  perform app.tell_player(v_other, 'inbox');
  return app.friends_json(v_uid);
end;
$$;
revoke execute on function app.friend_request(text) from public, anon;
grant execute on function app.friend_request(text) to authenticated;

-- Accept or decline a request that waits for the caller. The sender is not told of a decline.
create or replace function app.friend_answer(p_player_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  f app.friendships := app.lock_friendship(v_uid, p_player_id);
begin
  if f.addressee is distinct from v_uid or f.status <> 'pending' then
    perform app.fail('unknown_player');
  end if;
  if p_accept then
    perform app.accept_friend(f);
  else
    update app.friendships
    set status = 'declined'
    where requester = p_player_id and addressee = v_uid;
  end if;
  return app.friends_json(v_uid);
end;
$$;
revoke execute on function app.friend_answer(uuid, boolean) from public, anon;
grant execute on function app.friend_answer(uuid, boolean) to authenticated;

-- Stop being friends, or take back the caller's own request. One that was declined only goes from the
-- caller's list: its row stays, so that asking again still reaches nobody. Anything else is left alone.
create or replace function app.friend_remove(p_player_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  f app.friendships := app.lock_friendship(v_uid, p_player_id);
begin
  if f.status = 'accepted' or (f.status = 'pending' and f.requester = v_uid) then
    delete from app.friendships where requester = f.requester and addressee = f.addressee;
  elsif f.status = 'declined' and f.requester = v_uid then
    update app.friendships
    set answered_at = now()
    where requester = v_uid and addressee = p_player_id and answered_at is null;
  end if;
  return app.friends_json(v_uid);
end;
$$;
revoke execute on function app.friend_remove(uuid) from public, anon;
grant execute on function app.friend_remove(uuid) to authenticated;

-- The caller's friends, and the requests to them and from them.
create or replace function app.get_friends()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return app.friends_json(app.uid());
end;
$$;
revoke execute on function app.get_friends() from public, anon;
grant execute on function app.get_friends() to authenticated;

-- Invite a friend to the party the caller is in. A friend hears from one sender, and from one party, at
-- most every 30 s. For a friend who is in the party already it does nothing.
create or replace function app.friend_invite(p_player_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  l app.lobbies := app.member_lobby(
    (select lp.lobby_id from app.lobby_players lp where lp.player_id = v_uid));
begin
  if l.ranked then
    perform app.fail('not_allowed');
  end if;
  if not exists (
    select from app.friendships f
    where f.status = 'accepted'
      and (f.requester, f.addressee) in ((v_uid, p_player_id), (p_player_id, v_uid))
  ) then
    perform app.fail('unknown_player');
  end if;
  if exists (
    select from app.lobby_players lp where lp.lobby_id = l.id and lp.player_id = p_player_id
  ) then
    return true;
  end if;
  if (select count(*) from app.lobby_players lp where lp.lobby_id = l.id) >= 10 then
    perform app.fail('lobby_full');
  end if;
  if exists (
    select from app.lobby_invites i
    where i.to_id = p_player_id and (i.from_id = v_uid or i.lobby_id = l.id)
      and i.sent_at > now() - interval '30 seconds'
  ) then
    perform app.fail('rate_limited');
  end if;

  insert into app.lobby_invites (lobby_id, from_id, to_id, sent_at)
  values (l.id, v_uid, p_player_id, now())
  on conflict (lobby_id, to_id) do update
  set from_id = excluded.from_id, sent_at = excluded.sent_at, ended = false;
  perform app.tell_player(p_player_id, 'inbox');
  return true;
end;
$$;
revoke execute on function app.friend_invite(uuid) from public, anon;
grant execute on function app.friend_invite(uuid) to authenticated;

-- The caller's waiting requests and invitations.
create or replace function app.get_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return app.inbox_json(app.uid());
end;
$$;
revoke execute on function app.get_inbox() from public, anon;
grant execute on function app.get_inbox() to authenticated;

-- Put away the invitation to the party with this code.
create or replace function app.dismiss_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
begin
  update app.lobby_invites i
  set ended = true
  from app.lobbies l
  where l.code = upper(p_code) and i.lobby_id = l.id and i.to_id = v_uid;
  return app.inbox_json(v_uid);
end;
$$;
revoke execute on function app.dismiss_invite(text) from public, anon;
grant execute on function app.dismiss_invite(text) to authenticated;

-- API -------------------------------------------------------------------------------------------

create or replace function public.friend_request(p_nickname text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.friend_request(p_nickname) $$;
revoke execute on function public.friend_request(text) from public, anon;
grant execute on function public.friend_request(text) to authenticated;

create or replace function public.friend_answer(p_player_id uuid, p_accept boolean)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.friend_answer(p_player_id, p_accept) $$;
revoke execute on function public.friend_answer(uuid, boolean) from public, anon;
grant execute on function public.friend_answer(uuid, boolean) to authenticated;

create or replace function public.friend_remove(p_player_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.friend_remove(p_player_id) $$;
revoke execute on function public.friend_remove(uuid) from public, anon;
grant execute on function public.friend_remove(uuid) to authenticated;

create or replace function public.get_friends()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.get_friends() $$;
revoke execute on function public.get_friends() from public, anon;
grant execute on function public.get_friends() to authenticated;

create or replace function public.friend_invite(p_player_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select app.friend_invite(p_player_id) $$;
revoke execute on function public.friend_invite(uuid) from public, anon;
grant execute on function public.friend_invite(uuid) to authenticated;

create or replace function public.get_inbox()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.get_inbox() $$;
revoke execute on function public.get_inbox() from public, anon;
grant execute on function public.get_inbox() to authenticated;

create or replace function public.dismiss_invite(p_code text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.dismiss_invite(p_code) $$;
revoke execute on function public.dismiss_invite(text) from public, anon;
grant execute on function public.dismiss_invite(text) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
