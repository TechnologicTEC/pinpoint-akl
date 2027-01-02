-- Live matches: the engine that every mode shares, and Live Classic.
--
-- A match deals one round at a time. Each round is guessed, resolves, and shows its results for 8 s;
-- then the next one starts, or after the last one the final standings show. Nothing here runs on a
-- timer: when something is due, the first member to call match_tick makes it happen.
--
-- Every function that changes a match locks the lobby's row first and the match's second. So two
-- requests for one match run one after the other, and the later one sees what the earlier one did.
-- Whether a guess is in time goes by now(), the moment its request arrived, not by when it got the
-- lock.

-- Tables ----------------------------------------------------------------------------------------

-- One row per match, with the lobby's mode, map and settings as they were at its start.
create table app.matches (
  id            uuid primary key default gen_random_uuid(),
  lobby_id      uuid not null references app.lobbies (id) on delete cascade,
  mode          text not null
    check (mode in ('classic', 'duel', 'team_duel', 'last_standing', 'survival')),
  map_id        int not null references app.maps (id),
  movement      text not null check (movement in ('move', 'nomove', 'nmpz')),
  time_limit_s  int not null,
  rounds        int not null, -- classic only; the other modes end by their own rules
  -- How the match stands. It is settled as its last round resolves, while that round's results show.
  status        text not null default 'active'
    check (status in ('active', 'finished', 'abandoned')),
  phase         text not null default 'guessing' check (phase in ('guessing', 'results', 'over')),
  round_no      int not null default 0, -- 0 only until the first round is dealt
  phase_ends_at timestamptz, -- results phase only; a round has its own deadline
  empty_rounds  int not null default 0, -- rounds in a row, up to now, in which nobody guessed
  winning_team  int,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create index matches_lobby_idx on app.matches (lobby_id);

-- Who plays in each match: the lobby's members at its start.
create table app.match_players (
  match_id         uuid not null references app.matches (id) on delete cascade,
  player_id        uuid not null references app.profiles (id) on delete cascade,
  team             int,
  total_score      int not null default 0,
  total_distance_m float8 not null default 0, -- a round without a guess counts as the map's scale
  health           int,
  lives            int,
  eliminated_round int,
  left_at          timestamptz,
  place            int, -- null until finished
  xp_awarded       int, -- null until settled
  joined_at        timestamptz not null, -- when they joined the lobby
  primary key (match_id, player_id)
);
create index match_players_player_idx on app.match_players (player_id);

-- The rounds dealt so far.
create table app.match_rounds (
  match_id       uuid not null references app.matches (id) on delete cascade,
  round_no       int not null,
  location_id    bigint not null references app.locations (id),
  heading        int not null,
  started_at     timestamptz not null,
  deadline       timestamptz not null, -- a guess may still arrive up to 2 s later
  first_guess_at timestamptz,
  swaps          int not null default 0, -- how many bad locations were replaced
  multiplier     numeric not null default 1,
  resolved_at    timestamptz, -- null while the round is open
  damage         jsonb, -- {to_player, to_team, amount}
  primary key (match_id, round_no)
);

-- One row per guess. When a round resolves, each player still in who did not guess gets a row too,
-- with no pin and no guessed_at.
create table app.match_guesses (
  match_id   uuid not null,
  round_no   int not null,
  player_id  uuid not null references app.profiles (id) on delete cascade,
  lat        float8,
  lng        float8,
  distance_m float8,
  score      int not null,
  suburb_id  text,
  correct    boolean,
  lives_lost int, -- how many really went, which can be fewer than the round cost; survival only
  eliminated boolean not null default false,
  damage     int,
  guessed_at timestamptz,
  primary key (match_id, round_no, player_id),
  foreign key (match_id, round_no) references app.match_rounds (match_id, round_no)
    on delete cascade
);
create index match_guesses_player_idx on app.match_guesses (player_id);

-- The locations that players reported as bad. It keeps a match from dealing one of them again, and
-- counts towards each player's daily limit, which solo reports share.
create table app.match_reports (
  id          bigint generated always as identity primary key,
  match_id    uuid not null references app.matches (id) on delete cascade,
  round_no    int not null,
  location_id bigint not null references app.locations (id) on delete cascade,
  player_id   uuid not null references app.profiles (id) on delete cascade,
  reported_at timestamptz not null default now()
);
create index match_reports_match_idx on app.match_reports (match_id);
create index match_reports_player_idx on app.match_reports (player_id, reported_at);

alter table app.matches enable row level security;
alter table app.match_players enable row level security;
alter table app.match_rounds enable row level security;
alter table app.match_guesses enable row level security;
alter table app.match_reports enable row level security;

revoke all on app.matches, app.match_players, app.match_rounds, app.match_guesses, app.match_reports
  from public, anon, authenticated;

-- Who is in a match -----------------------------------------------------------------------------

-- The players still in a match: not eliminated, and not gone.
create or replace function app.still_in(m app.matches)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select mp.player_id
  from app.match_players mp
  where mp.match_id = m.id and mp.eliminated_round is null and mp.left_at is null;
$$;
revoke execute on function app.still_in(app.matches) from public, anon;

-- How many sides are still in a match: teams where there are teams, players otherwise. With only one
-- left, that one wins.
create or replace function app.sides_left(m app.matches)
returns int
language sql
stable
set search_path = ''
as $$
  select count(distinct coalesce(mp.team::text, mp.player_id::text))::int
  from app.match_players mp
  where mp.match_id = m.id and mp.player_id in (select app.still_in(m));
$$;
revoke execute on function app.sides_left(app.matches) from public, anon;

-- The rules of each mode ------------------------------------------------------------------------

-- The five functions below hold everything that differs between modes. Each runs under the match's
-- lock, and raises an error for a mode it has no branch for.

-- Before the first round: give the players their starting health or lives.
create or replace function app.mode_setup(m app.matches)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case m.mode
    when 'classic' then null;
  end case;
end;
$$;
revoke execute on function app.mode_setup(app.matches) from public, anon;

-- After each guess, before the round can resolve.
create or replace function app.mode_on_guess(m app.matches, p_round_no int)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case m.mode
    when 'classic' then null;
  end case;
end;
$$;
revoke execute on function app.mode_on_guess(app.matches, int) from public, anon;

-- Once when a round resolves: set damage, lives and eliminations. By then everyone still in has a row
-- in match_guesses for the round, and the totals include it.
create or replace function app.mode_resolve(m app.matches, p_round_no int)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case m.mode
    when 'classic' then null;
  end case;
end;
$$;
revoke execute on function app.mode_resolve(app.matches, int) from public, anon;

-- After mode_resolve: whether that round was the last. The engine itself ends a match with fewer than
-- two sides left.
create or replace function app.mode_is_over(m app.matches)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  case m.mode
    when 'classic' then return m.round_no = m.rounds;
  end case;
end;
$$;
revoke execute on function app.mode_is_over(app.matches) from public, anon;

-- When a match finishes: set every player's place, 1 for the winners, and the winning team. The match
-- can also finish between rounds or in the middle of one, when players leave.
create or replace function app.mode_rank(m app.matches)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case m.mode
    -- The highest total, then the smallest total distance. Those who left come after the rest.
    when 'classic' then
      update app.match_players mp
      set place = ranked.place
      from (
        select player_id, rank() over (
          order by left_at is not null, total_score desc, total_distance_m) as place
        from app.match_players
        where match_id = m.id
      ) ranked
      where mp.match_id = m.id and mp.player_id = ranked.player_id;
  end case;
end;
$$;
revoke execute on function app.mode_rank(app.matches) from public, anon;

-- The engine ------------------------------------------------------------------------------------

-- A match of a lobby the caller is in, with the lobby and then the match locked until the transaction
-- ends.
create or replace function app.member_match(p_match_id uuid)
returns app.matches
language plpgsql
set search_path = ''
as $$
declare
  v_lobby_id uuid;
  m app.matches;
begin
  perform app.uid();
  select lobby_id into v_lobby_id from app.matches where id = p_match_id;
  if not found then
    perform app.fail('unknown_match');
  end if;
  perform app.member_lobby(v_lobby_id);
  select * into m from app.matches where id = p_match_id for update;
  return m;
end;
$$;
revoke execute on function app.member_match(uuid) from public, anon;

-- The round p_round_no, which the caller must be able to guess now: they are still in the match, and
-- the round is open and at most 2 s past its deadline.
create or replace function app.open_round(m app.matches, p_round_no int)
returns app.match_rounds
language plpgsql
set search_path = ''
as $$
declare
  r app.match_rounds;
begin
  if app.uid() not in (select app.still_in(m)) then
    perform app.fail('not_in_match');
  end if;
  select * into r
  from app.match_rounds
  where match_id = m.id and round_no = m.round_no and round_no = p_round_no
    and m.phase = 'guessing' and now() <= deadline + interval '2 seconds';
  if not found then
    perform app.fail('round_over');
  end if;
  return r;
end;
$$;
revoke execute on function app.open_round(app.matches, int) from public, anon;

-- Draw a location that the match has not used yet. Suburb Survival needs one in a suburb.
create or replace function app.deal_match_location(m app.matches)
returns bigint
language sql
volatile
set search_path = ''
as $$
  select (app.deal_locations(
    m.map_id, 1,
    array(
      select r.location_id from app.match_rounds r where r.match_id = m.id
      union
      select b.location_id from app.match_reports b where b.match_id = m.id
    ),
    m.mode = 'survival'))[1];
$$;
revoke execute on function app.deal_match_location(app.matches) from public, anon;

-- When a round that starts now ends: after 3 s for the panorama to load, plus the time limit.
create or replace function app.round_deadline(m app.matches)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now() + make_interval(secs => 3 + m.time_limit_s);
$$;
revoke execute on function app.round_deadline(app.matches) from public, anon;

-- Start the next round of a match at this location.
create or replace function app.start_round(m app.matches, p_location_id bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into app.match_rounds (match_id, round_no, location_id, heading, started_at, deadline)
  values (
    m.id, m.round_no + 1, p_location_id, floor(random() * 360)::int, now(), app.round_deadline(m));
  update app.matches
  set round_no = m.round_no + 1, phase = 'guessing', phase_ends_at = null
  where id = m.id;
end;
$$;
revoke execute on function app.start_round(app.matches, bigint) from public, anon;

-- Settle a match as 'finished' or 'abandoned', once. One in which nobody has made a guess is always
-- abandoned: nobody has won it. A finished one ranks its players and gives 100 XP to each who did not
-- leave, eliminated or not, and 100 more and the first_win badge to the winners. Nothing that players
-- do afterwards changes that.
create or replace function app.settle_match(m app.matches, p_status text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_status text := case
    when exists (
      select from app.match_rounds r where r.match_id = m.id and r.first_guess_at is not null
    ) then p_status
    else 'abandoned'
  end;
begin
  if v_status = 'finished' then
    perform app.mode_rank(m);
  end if;
  update app.match_players
  set xp_awarded = case
    when v_status <> 'finished' or left_at is not null then 0
    when place = 1 then 200
    else 100
  end
  where match_id = m.id;
  if v_status = 'finished' then
    update app.profiles p
    set xp = p.xp + mp.xp_awarded, last_seen_at = now()
    from app.match_players mp
    where mp.match_id = m.id and mp.player_id = p.id and mp.left_at is null;
    perform app.award_badge(mp.player_id, 'first_win')
    from app.match_players mp
    where mp.match_id = m.id and mp.left_at is null and mp.place = 1;
  end if;
  update app.matches set status = v_status, finished_at = now() where id = m.id;
end;
$$;
revoke execute on function app.settle_match(app.matches, text) from public, anon;

-- Show the final standings of a match that is settled.
create or replace function app.close_match(m app.matches)
returns void
language sql
set search_path = ''
as $$
  update app.matches set phase = 'over', phase_ends_at = null where id = m.id;
$$;
revoke execute on function app.close_match(app.matches) from public, anon;

-- End a match at once as 'finished' or 'abandoned', with no results to show first.
create or replace function app.end_match(m app.matches, p_status text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform app.settle_match(m, p_status);
  perform app.close_match(m);
end;
$$;
revoke execute on function app.end_match(app.matches, text) from public, anon;

-- Close the round being guessed: score it, apply the mode's rules, then show its results for 8 s. If
-- it was the last round the match is settled already, and the final standings follow the results. Two
-- rounds running without a single guess mean that everyone has gone: that ends the match at once.
create or replace function app.resolve_round(m app.matches)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into app.match_guesses (match_id, round_no, player_id, score)
  select m.id, m.round_no, p.player_id, 0
  from app.still_in(m) as p (player_id)
  on conflict do nothing;

  update app.match_players mp
  set total_score = mp.total_score + g.score,
      total_distance_m = mp.total_distance_m + coalesce(g.distance_m, map.scale_m)
  from app.match_guesses g
  join app.maps map on map.id = m.map_id
  where mp.match_id = m.id
    and g.match_id = m.id and g.round_no = m.round_no and g.player_id = mp.player_id;
  perform app.mode_resolve(m, m.round_no);

  update app.match_rounds set resolved_at = now() where match_id = m.id and round_no = m.round_no;
  update app.matches
  set phase = 'results',
      phase_ends_at = now() + interval '8 seconds',
      empty_rounds = case when exists (
        select from app.match_guesses g
        where g.match_id = m.id and g.round_no = m.round_no and g.guessed_at is not null
      ) then 0 else empty_rounds + 1 end
  where id = m.id
  returning * into m;

  if m.empty_rounds >= 2 then
    perform app.end_match(m, 'abandoned');
  elsif app.sides_left(m) < 2 or app.mode_is_over(m) then
    perform app.settle_match(m, 'finished');
  end if;
end;
$$;
revoke execute on function app.resolve_round(app.matches) from public, anon;

-- Resolve the round being guessed if everyone still in has guessed.
create or replace function app.resolve_if_complete(m app.matches)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select from app.still_in(m) as p (player_id)
    where not exists (
      select from app.match_guesses g
      where g.match_id = m.id and g.round_no = m.round_no and g.player_id = p.player_id
    )
  ) then
    perform app.resolve_round(m);
  end if;
end;
$$;
revoke execute on function app.resolve_if_complete(app.matches) from public, anon;

-- Leaving ---------------------------------------------------------------------------------------

-- Take a player who leaves a lobby out of its running match, if they play in it. The others no longer
-- wait for them; a last side left wins at once. Once the match is settled, leaving changes nothing in
-- it. The caller holds the lobby's lock.
create or replace function app.leave_match(p_lobby_id uuid, p_player uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  m app.matches;
begin
  select * into m
  from app.matches
  where id = (select l.match_id from app.lobbies l where l.id = p_lobby_id) and status = 'active'
  for update;
  update app.match_players
  set left_at = now()
  where match_id = m.id and player_id = p_player and left_at is null;
  if not found then
    return;
  end if;
  if app.sides_left(m) < 2 then
    perform app.end_match(m, 'finished');
  elsif m.phase = 'guessing' then
    perform app.resolve_if_complete(m);
  end if;
end;
$$;
revoke execute on function app.leave_match(uuid, uuid) from public, anon;

-- Take a player out of a lobby and its running match, if they are in it. A host passes the lobby on
-- to the member who has been there longest; the last one out closes it.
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

-- Take a player out of their lobby and every match before their profile goes, as deleting an account
-- does not call leave_lobby. Left to the foreign keys, the lobby would keep a host who is gone. The
-- match rows cannot wait for the keys either: when one statement deletes two players of a match, the
-- second one's leaving ranks the first one's row, whose profile is gone by then.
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
  delete from app.match_guesses where player_id = old.id;
  delete from app.match_players where player_id = old.id;
  return old;
end;
$$;
revoke execute on function app.leave_before_delete() from public, anon;

-- Bad locations ---------------------------------------------------------------------------------

-- Whether a player's next report may make its location stale: they have sent fewer than ten in the
-- last 24 hours, in solo games and live matches together. A solo report counts from its game's start.
-- Reports at the same time count one after the other, so that together they cannot pass the limit:
-- the player's row stays locked until the transaction ends. Any lobby and match are locked before it.
create or replace function app.may_mark_stale(p_player uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform from app.profiles p where p.id = p_player for no key update;
  return (
    select coalesce(sum(g.bad_reports), 0)
    from app.games g
    where g.player_id = p_player and g.created_at > now() - interval '24 hours'
  ) + (
    select count(*)
    from app.match_reports b
    where b.player_id = p_player and b.reported_at > now() - interval '24 hours'
  ) < 10;
end;
$$;
revoke execute on function app.may_mark_stale(uuid) from public, anon;

-- Swap the location of the round being played for another and restart its clock, when its panorama
-- does not load. In a Suburb Streak the new location is in a suburb too.
--
-- A game allows three reports: a player could otherwise swap every place they do not know. A location
-- that was rejected after it was dealt has no panorama left, so swapping it is free.
--
-- The bad location goes stale: no game draws it until an admin checks it again. That takes it from
-- everyone, so one player can do it only ten times in any 24 hours, live matches included, and only
-- from a game started in that time. Past that the round is still swapped.
create or replace function app.report_bad_location(p_game_id uuid, p_round_no int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g app.games := app.own_game_on_round(p_game_id, p_round_no);
  v_used bigint[];
  v_bad bigint;
  v_trusted boolean;
begin
  select array_agg(r.location_id), max(r.location_id) filter (where r.round_no = g.current_round)
  into v_used, v_bad
  from app.game_rounds r
  where r.game_id = g.id;

  if exists (select from app.locations l where l.id = v_bad and l.status <> 'rejected') then
    if g.bad_reports >= 3 then
      perform app.fail('rate_limited');
    end if;
    v_trusted := app.may_mark_stale(g.player_id) and g.created_at > now() - interval '24 hours';
    update app.games set bad_reports = bad_reports + 1 where id = g.id;
  end if;

  -- Draw before the bad one goes stale: that can leave the map under its 150 locations.
  update app.game_rounds
  set location_id = (app.deal_locations(g.map_id, 1, v_used, g.mode = 'streak'))[1],
      heading = floor(random() * 360)::int,
      started_at = now()
  where game_id = g.id and round_no = g.current_round;

  if v_trusted then
    update app.locations set status = 'stale' where id = v_bad and status = 'verified';
    perform app.refresh_map_counts();
  end if;
  return app.round_json(g);
end;
$$;
revoke execute on function app.report_bad_location(uuid, int) from public, anon;
grant execute on function app.report_bad_location(uuid, int) to authenticated;

-- JSON shapes -----------------------------------------------------------------------------------

-- The last resolved round of a match, with everyone's pins and the answer. Only for a match that is
-- not being guessed. Only Suburb Survival shows the suburb, as its outline is long.
create or replace function app.match_result_json(m app.matches)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'round_no', r.round_no,
    'actual', jsonb_build_object('lat', l.lat, 'lng', l.lng),
    'actual_suburb', (
      select jsonb_build_object('id', s.id, 'name', s.name, 'paths', app.suburb_paths(s.geom))
      from app.suburbs s
      where s.id = l.suburb_id and m.mode = 'survival'
    ),
    'guesses', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'player_id', g.player_id,
        'guess', case
          when g.guessed_at is not null then jsonb_build_object('lat', g.lat, 'lng', g.lng)
        end,
        'distance_m', g.distance_m,
        'score', g.score,
        'correct', g.correct,
        'life_lost', g.lives_lost > 0,
        'lives_lost', g.lives_lost,
        'eliminated', g.eliminated,
        'damage', g.damage
      ) order by mp.joined_at, mp.player_id), '[]')
      from app.match_guesses g
      join app.match_players mp on mp.match_id = g.match_id and mp.player_id = g.player_id
      where g.match_id = r.match_id and g.round_no = r.round_no
    ),
    'damage', r.damage
  )
  from app.match_rounds r
  join app.locations l on l.id = r.location_id
  where r.match_id = m.id and r.resolved_at is not null
  order by r.round_no desc
  limit 1;
$$;
revoke execute on function app.match_result_json(app.matches) from public, anon;

-- A match as the caller may see it. While a round is guessed this gives its panorama but never the
-- position, and says who has guessed but not where; only the caller's own pin is shown. The places, the
-- winners and the XP come with the final standings: in the results of the last round only the status
-- tells that it was the last.
create or replace function app.match_json(m app.matches)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'match_id', m.id,
    'mode', m.mode,
    'map', (select app.map_json(map) from app.maps map where map.id = m.map_id),
    'settings', jsonb_build_object(
      'movement', m.movement, 'time_limit_s', m.time_limit_s, 'rounds', m.rounds),
    'status', m.status,
    'phase', m.phase,
    'round_no', m.round_no,
    'total_rounds', case when m.mode = 'classic' then m.rounds end,
    'multiplier', r.multiplier,
    'target', case when m.phase = 'guessing' then jsonb_build_object('pano_id', l.pano_id) end,
    'heading', case when m.phase = 'guessing' then r.heading end,
    'started_at', case when m.phase = 'guessing' then r.started_at end,
    'deadline', case when m.phase = 'guessing' then r.deadline end,
    'phase_ends_at', m.phase_ends_at,
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'player_id', p.id,
        'nickname', p.nickname,
        'team', mp.team,
        'in_match', mp.eliminated_round is null and mp.left_at is null,
        'left', mp.left_at is not null,
        'has_guessed', g.guessed_at is not null,
        'total_score', mp.total_score,
        'health', case when m.mode = 'duel' then mp.health end,
        'lives', mp.lives,
        'eliminated_round', mp.eliminated_round,
        'place', case when m.phase = 'over' then mp.place end
      ) order by mp.joined_at, mp.player_id), '[]')
      from app.match_players mp
      join app.profiles p on p.id = mp.player_id
      left join app.match_guesses g
        on g.match_id = m.id and g.round_no = m.round_no and g.player_id = mp.player_id
      where mp.match_id = m.id
    ),
    'teams', case when m.mode = 'team_duel' then (
      select jsonb_agg(jsonb_build_object('team', t.team, 'health', t.health) order by t.team)
      from (
        select mp.team, max(mp.health) as health -- the same for every member
        from app.match_players mp
        where mp.match_id = m.id
        group by mp.team
      ) t
    ) end,
    'my_guess', (
      select jsonb_build_object('lat', g.lat, 'lng', g.lng)
      from app.match_guesses g
      where g.match_id = m.id and g.round_no = m.round_no and g.player_id = app.uid()
        and g.guessed_at is not null
    ),
    'i_am_in', exists (
      select from app.match_players mp
      where mp.match_id = m.id and mp.player_id = app.uid() and mp.left_at is null
    ),
    'result', case when m.phase <> 'guessing' then app.match_result_json(m) end,
    'winners', case when m.phase = 'over' then (
      select coalesce(jsonb_agg(mp.player_id order by mp.joined_at, mp.player_id), '[]')
      from app.match_players mp
      where mp.match_id = m.id and mp.place = 1
    ) end,
    'winning_team', case when m.phase = 'over' then m.winning_team end,
    'xp_gained', case when m.phase = 'over' then (
      select mp.xp_awarded
      from app.match_players mp
      where mp.match_id = m.id and mp.player_id = app.uid()
    ) end
  )
  from app.match_rounds r
  join app.locations l on l.id = r.location_id
  where r.match_id = m.id and r.round_no = m.round_no;
$$;
revoke execute on function app.match_json(app.matches) from public, anon;

-- A lobby, its members, longest-present first, and the match being played or just over, as the caller
-- may see them.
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
    'match', (select app.match_json(m) from app.matches m where m.id = l.match_id),
    'server_now', now()
  )
  from app.lobbies l
  where l.id = p_lobby_id;
$$;
revoke execute on function app.state_json(uuid) from public, anon;

-- Rules behind the API --------------------------------------------------------------------------

-- Start a match with everyone in the lobby: the host only, with a number of players that suits the
-- mode, and somebody in each team.
create or replace function app.start_match(p_lobby_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
  m app.matches;
  v_players int;
  v_teams int;
  v_min int;
  v_max int;
begin
  if l.host_id <> app.uid() then
    perform app.fail('not_host');
  end if;
  if l.status <> 'open' then
    perform app.fail('match_running');
  end if;
  select count(*), count(distinct lp.team) into v_players, v_teams
  from app.lobby_players lp
  where lp.lobby_id = l.id;
  select min_players, max_players into v_min, v_max from app.mode_limits(l.mode);
  if v_players < v_min then
    perform app.fail('not_enough_players');
  end if;
  if v_players > v_max then
    perform app.fail('too_many_players');
  end if;
  if l.mode = 'team_duel' and v_teams < 2 then
    perform app.fail('bad_teams');
  end if;

  insert into app.matches (lobby_id, mode, map_id, movement, time_limit_s, rounds)
  values (l.id, l.mode, l.map_id, l.movement, l.time_limit_s, l.rounds)
  returning * into m;
  insert into app.match_players (match_id, player_id, team, joined_at)
  select m.id, lp.player_id, lp.team, lp.joined_at
  from app.lobby_players lp
  where lp.lobby_id = l.id;
  -- This keeps the guest purge away from those who only play live. The match itself goes with its
  -- lobby, a day after the last of them has gone.
  update app.profiles p
  set last_seen_at = now()
  from app.match_players mp
  where mp.match_id = m.id and mp.player_id = p.id;
  perform app.mode_setup(m);
  perform app.start_round(m, app.deal_match_location(m));

  update app.lobbies set status = 'in_match', match_id = m.id where id = l.id;
  perform app.touch_lobby(l.id);
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.start_match(uuid) from public, anon;
grant execute on function app.start_match(uuid) to authenticated;

-- Guess the round being played. The last guess awaited resolves it.
create or replace function app.match_guess(
  p_match_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.matches := app.member_match(p_match_id);
  r app.match_rounds := app.open_round(m, p_round_no);
begin
  if not app.valid_pin(p_lat, p_lng) then
    perform app.fail('invalid_guess');
  end if;
  insert into app.match_guesses (
    match_id, round_no, player_id, lat, lng, distance_m, score, guessed_at)
  select m.id, r.round_no, app.uid(), p_lat, p_lng, d.distance_m,
         app.score_for(d.distance_m, map.scale_m), now()
  from app.locations l
  cross join lateral (select app.haversine_m(l.lat, l.lng, p_lat, p_lng) as distance_m) d
  join app.maps map on map.id = m.map_id
  where l.id = r.location_id
  on conflict do nothing;
  if not found then
    perform app.fail('already_guessed');
  end if;
  update app.match_rounds
  set first_guess_at = now()
  where match_id = m.id and round_no = r.round_no and first_guess_at is null;

  perform app.mode_on_guess(m, r.round_no);
  perform app.resolve_if_complete(m);
  perform app.touch_lobby(m.lobby_id);
  return app.state_json(m.lobby_id);
end;
$$;
revoke execute on function app.match_guess(uuid, int, float8, float8) from public, anon;
grant execute on function app.match_guess(uuid, int, float8, float8) to authenticated;

-- Do what is due in a match, if anything: resolve a round 2 s after its deadline, or go on to the next
-- one, or to the final standings, when the results have been shown. Any member of the lobby may call
-- it. A map that has run out of locations ends the match with the places as they stand.
create or replace function app.match_tick(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.matches := app.member_match(p_match_id);
  v_next bigint;
begin
  if m.phase = 'guessing' and exists (
    select from app.match_rounds r
    where r.match_id = m.id and r.round_no = m.round_no
      and now() > r.deadline + interval '2 seconds'
  ) then
    perform app.resolve_round(m);
    perform app.touch_lobby(m.lobby_id);
  elsif m.phase = 'results' and now() >= m.phase_ends_at then
    if m.status <> 'active' then
      perform app.close_match(m);
    else
      begin
        v_next := app.deal_match_location(m);
      exception when raise_exception then
        v_next := null; -- no_locations
      end;
      if v_next is not null then
        perform app.start_round(m, v_next);
      else
        perform app.end_match(m, 'finished');
      end if;
    end if;
    perform app.touch_lobby(m.lobby_id);
  end if;
  return app.state_json(m.lobby_id);
end;
$$;
revoke execute on function app.match_tick(uuid) from public, anon;
grant execute on function app.match_tick(uuid) to authenticated;

-- Restart the round being played at another location, for everyone, when its panorama does not load.
-- The guesses made so far are dropped. At most twice a round, and three times a match for each player,
-- as in a solo game: a player could otherwise undo every round that goes against them.
--
-- Everyone's panorama fails at about the same moment, so several players report the same location one
-- after another. In the 3 s after a restart, only the player who caused it has certainly seen the new
-- location: a report from anyone else is about the old one and changes nothing.
--
-- The bad location goes stale: no game draws it until an admin checks it again. One player can do
-- that only ten times in any 24 hours, solo games included; past that the round still restarts.
create or replace function app.match_report_bad(p_match_id uuid, p_round_no int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.matches := app.member_match(p_match_id);
  r app.match_rounds := app.open_round(m, p_round_no);
  v_uid uuid := app.uid();
  v_next bigint;
  v_trusted boolean;
begin
  if r.swaps > 0 and now() < r.started_at + interval '3 seconds' and v_uid is distinct from (
    select b.player_id
    from app.match_reports b
    where b.match_id = m.id
    order by b.id desc
    limit 1
  ) then
    return app.state_json(m.lobby_id);
  end if;
  if r.swaps >= 2 or (
    select count(*) from app.match_reports b where b.match_id = m.id and b.player_id = v_uid
  ) >= 3 then
    perform app.fail('rate_limited');
  end if;

  -- Draw before the bad one goes stale: that can leave the map under its 150 locations.
  v_next := app.deal_match_location(m);
  v_trusted := app.may_mark_stale(v_uid);
  insert into app.match_reports (match_id, round_no, location_id, player_id)
  values (m.id, r.round_no, r.location_id, v_uid);

  delete from app.match_guesses where match_id = m.id and round_no = r.round_no;
  update app.match_rounds
  set location_id = v_next,
      heading = floor(random() * 360)::int,
      started_at = now(),
      deadline = app.round_deadline(m),
      first_guess_at = null,
      swaps = swaps + 1
  where match_id = m.id and round_no = r.round_no;

  if v_trusted then
    update app.locations set status = 'stale' where id = r.location_id and status = 'verified';
    perform app.refresh_map_counts();
  end if;
  perform app.touch_lobby(m.lobby_id);
  return app.state_json(m.lobby_id);
end;
$$;
revoke execute on function app.match_report_bad(uuid, int) from public, anon;
grant execute on function app.match_report_bad(uuid, int) to authenticated;

-- Go back to the lobby once the match is over, with nobody ready: the host only. In a lobby that is
-- already open this changes nothing.
create or replace function app.rematch(p_lobby_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
begin
  if l.host_id <> app.uid() then
    perform app.fail('not_host');
  end if;
  if exists (select from app.matches m where m.id = l.match_id and m.phase <> 'over') then
    perform app.fail('match_running');
  end if;
  if l.status <> 'open' then
    update app.lobbies set status = 'open', match_id = null where id = l.id;
    update app.lobby_players set ready = false where lobby_id = l.id;
    perform app.touch_lobby(l.id);
  end if;
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.rematch(uuid) from public, anon;
grant execute on function app.rematch(uuid) to authenticated;

-- API -------------------------------------------------------------------------------------------

create or replace function public.start_match(p_lobby_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.start_match(p_lobby_id) $$;
revoke execute on function public.start_match(uuid) from public, anon;
grant execute on function public.start_match(uuid) to authenticated;

create or replace function public.match_guess(
  p_match_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.match_guess(p_match_id, p_round_no, p_lat, p_lng) $$;
revoke execute on function public.match_guess(uuid, int, float8, float8) from public, anon;
grant execute on function public.match_guess(uuid, int, float8, float8) to authenticated;

create or replace function public.match_tick(p_match_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.match_tick(p_match_id) $$;
revoke execute on function public.match_tick(uuid) from public, anon;
grant execute on function public.match_tick(uuid) to authenticated;

create or replace function public.match_report_bad(p_match_id uuid, p_round_no int)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.match_report_bad(p_match_id, p_round_no) $$;
revoke execute on function public.match_report_bad(uuid, int) from public, anon;
grant execute on function public.match_report_bad(uuid, int) to authenticated;

create or replace function public.rematch(p_lobby_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.rematch(p_lobby_id) $$;
revoke execute on function public.rematch(uuid) from public, anon;
grant execute on function public.rematch(uuid) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
