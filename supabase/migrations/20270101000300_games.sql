-- Solo games: dealing rounds, scoring guesses, and the XP and badges for finishing.
--
-- The rules are those of the browser game in src/api/localApi.ts. Every function that plays a game
-- first locks its row with app.own_game, so two requests for one game run one after the other.

-- Tables ----------------------------------------------------------------------------------------

-- One row per game a player starts.
create table app.games (
  id             uuid primary key default gen_random_uuid(),
  player_id      uuid not null references app.profiles (id) on delete cascade,
  map_id         int not null references app.maps (id),
  mode           text not null check (mode in ('classic', 'daily', 'challenge', 'streak')),
  movement       text not null check (movement in ('move', 'nomove', 'nmpz')),
  time_limit_s   int, -- null for no limit
  rounds         int not null, -- 0 for streak games, which have no set number
  challenge_id   bigint,
  status         text not null default 'active' check (status in ('active', 'finished')),
  total_score    int not null default 0,
  current_round  int not null default 1, -- stays on the last round once finished
  streak         int, -- streak games only
  xp_awarded     int, -- null until finished
  badges_awarded text[], -- the badges new to the player; null until finished
  created_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index games_player_idx on app.games (player_id, created_at desc);

-- The rounds of each game, answered or not.
create table app.game_rounds (
  game_id         uuid not null references app.games (id) on delete cascade,
  round_no        int not null,
  location_id     bigint not null references app.locations (id),
  heading         int not null,
  started_at      timestamptz, -- stamped when the player first fetches the round
  guess_lat       float8, -- null for no guess
  guess_lng       float8,
  guess_suburb_id text references app.suburbs (id), -- streak games only
  distance_m      float8,
  score           int,
  guessed_at      timestamptz, -- null until the round is answered
  primary key (game_id, round_no)
);

alter table app.games enable row level security;
alter table app.game_rounds enable row level security;

revoke all on app.games, app.game_rounds from public, anon, authenticated;

-- Finding and making games ----------------------------------------------------------------------

-- The caller's game with this id, locked until the transaction ends.
create or replace function app.own_game(p_game_id uuid)
returns app.games
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  g app.games;
begin
  select * into g from app.games where id = p_game_id and player_id = v_uid for update;
  if not found then
    perform app.fail('unknown_game');
  end if;
  return g;
end;
$$;
revoke execute on function app.own_game(uuid) from public, anon;

-- As own_game, for a game that must be on round p_round_no.
create or replace function app.own_game_on_round(p_game_id uuid, p_round_no int)
returns app.games
language plpgsql
set search_path = ''
as $$
declare
  g app.games := app.own_game(p_game_id);
begin
  if g.status = 'finished' then
    perform app.fail('game_finished');
  end if;
  if p_round_no is distinct from g.current_round then
    perform app.fail('wrong_round');
  end if;
  return g;
end;
$$;
revoke execute on function app.own_game_on_round(uuid, int) from public, anon;

-- Draw p_count verified locations of a map at random, none of them in p_exclude, and only ones in
-- a suburb when p_need_suburb is set. The map must be online: at least 150 verified locations.
create or replace function app.deal_locations(
  p_map_id int, p_count int, p_exclude bigint[], p_need_suburb boolean default false)
returns bigint[]
language plpgsql
set search_path = ''
as $$
declare
  v_verified bigint;
  v_ids bigint[];
begin
  select count(*) into v_verified
  from app.map_locations ml
  join app.locations l on l.id = ml.location_id
  where ml.map_id = p_map_id and l.status = 'verified';

  select array_agg(drawn.id) into v_ids
  from (
    select l.id
    from app.map_locations ml
    join app.locations l on l.id = ml.location_id
    where ml.map_id = p_map_id and l.status = 'verified'
      and l.id <> all (p_exclude)
      and (l.suburb_id is not null or not p_need_suburb)
    order by random()
    limit p_count
  ) drawn;

  if v_verified < 150 or coalesce(cardinality(v_ids), 0) < p_count then
    perform app.fail('no_locations');
  end if;
  return v_ids;
end;
$$;
revoke execute on function app.deal_locations(int, int, bigint[], boolean) from public, anon;

-- Start a game for the caller, with one round per location and a random heading for each. The
-- settings must already be checked. Casting by way of numeric accepts a whole number sent as 60.0.
create or replace function app.create_game(
  p_map_id int, p_mode text, p_settings jsonb, p_location_ids bigint[],
  p_challenge_id bigint default null)
returns app.games
language plpgsql
set search_path = ''
as $$
declare
  g app.games;
begin
  insert into app.games (player_id, map_id, mode, movement, time_limit_s, rounds, challenge_id)
  values (
    app.uid(), p_map_id, p_mode, p_settings ->> 'movement',
    (p_settings ->> 'time_limit_s')::numeric::int, (p_settings ->> 'rounds')::numeric::int,
    p_challenge_id)
  returning * into g;
  insert into app.game_rounds (game_id, round_no, location_id, heading)
  select g.id, dealt.round_no, dealt.location_id, floor(random() * 360)::int
  from unnest(p_location_ids) with ordinality as dealt (location_id, round_no);
  return g;
end;
$$;
revoke execute on function app.create_game(int, text, jsonb, bigint[], bigint) from public, anon;

-- JSON shapes -----------------------------------------------------------------------------------

-- A game as the API returns it. There are no challenges yet, so challenge_slug is always null.
create or replace function app.handle_json(g app.games)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'game_id', g.id,
    'map', (select app.map_json(m) from app.maps m where m.id = g.map_id),
    'settings', jsonb_build_object(
      'movement', g.movement, 'time_limit_s', g.time_limit_s, 'rounds', g.rounds),
    'mode', g.mode,
    'challenge_slug', null,
    'status', g.status
  );
$$;
revoke execute on function app.handle_json(app.games) from public, anon;

-- The round being played, which must have started. It gives the panorama but never the position.
create or replace function app.round_json(g app.games)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'round_no', r.round_no,
    'total_rounds', g.rounds,
    'target', jsonb_build_object('pano_id', l.pano_id),
    'heading', r.heading,
    'started_at', r.started_at,
    'deadline', r.started_at + make_interval(secs => g.time_limit_s),
    'total_score', g.total_score
  )
  from app.game_rounds r
  join app.locations l on l.id = r.location_id
  where r.game_id = g.id and r.round_no = g.current_round;
$$;
revoke execute on function app.round_json(app.games) from public, anon;

-- The results of a game's answered rounds, in order, each with the running total.
create or replace function app.results_json(g app.games)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
    'round_no', r.round_no,
    'actual', jsonb_build_object('lat', r.lat, 'lng', r.lng),
    'guess', case
      when r.guess_lat is not null then jsonb_build_object('lat', r.guess_lat, 'lng', r.guess_lng)
    end,
    'distance_m', r.distance_m,
    'score', r.score,
    'total_score', r.total_score,
    'finished', g.status = 'finished' and r.round_no = g.current_round
  ) order by r.round_no)
  from (
    select gr.*, l.lat, l.lng, sum(gr.score) over (order by gr.round_no) as total_score
    from app.game_rounds gr
    join app.locations l on l.id = gr.location_id
    where gr.game_id = g.id and gr.guessed_at is not null
  ) r;
$$;
revoke execute on function app.results_json(app.games) from public, anon;

-- A profile as `viewer` may see it, or null when there is none with that id. Now with the number of
-- games finished and the best total of a five-round classic game.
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
    'is_me', p.id is not distinct from viewer,
    'is_admin', p.is_admin and p.id is not distinct from viewer,
    'created_at', p.created_at
  )
  from app.profiles p
  cross join lateral (
    select
      count(*) as games,
      coalesce(max(g.total_score) filter (where g.mode = 'classic' and g.rounds = 5), 0)
        as best_score
    from app.games g
    where g.player_id = p.id and g.status = 'finished'
  ) played
  where p.id = profile_json.profile_id;
$$;
revoke execute on function app.profile_json(uuid, uuid) from public, anon;

-- XP and badges ---------------------------------------------------------------------------------

-- Give a player a badge. True when they did not have it yet.
create or replace function app.award_badge(p_profile uuid, p_slug text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  insert into app.profile_badges (profile_id, badge_slug) values (p_profile, p_slug)
  on conflict do nothing;
  return found;
end;
$$;
revoke execute on function app.award_badge(uuid, text) from public, anon;

-- Finish a game whose last round is answered: give its player the XP and badges it earned. The
-- caller holds the game's lock and has checked that it is still active, so this runs once per game.
create or replace function app.finish_game(p_game_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  g app.games;
  v_badges text[] := '{}';
begin
  update app.games
  set status = 'finished', finished_at = now(), xp_awarded = floor(total_score / 100)
  where id = p_game_id
  returning * into g;
  update app.profiles set xp = xp + g.xp_awarded, last_seen_at = now() where id = g.player_id;

  if app.award_badge(g.player_id, 'first_game') then
    v_badges := v_badges || 'first_game'::text;
  end if;
  if exists (select from app.game_rounds r where r.game_id = g.id and r.score = 5000)
    and app.award_badge(g.player_id, 'perfect_round') then
    v_badges := v_badges || 'perfect_round'::text;
  end if;
  if g.rounds = 5 and g.total_score >= 20000 and app.award_badge(g.player_id, 'big_game') then
    v_badges := v_badges || 'big_game'::text;
  end if;
  update app.games set badges_awarded = v_badges where id = g.id;
end;
$$;
revoke execute on function app.finish_game(uuid) from public, anon;

-- Rules behind the API --------------------------------------------------------------------------

-- Start a classic game on a map. There are no challenges yet, so every challenge slug is unknown.
create or replace function app.start_game(
  p_map_slug text, p_settings jsonb, p_challenge_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_map_id int;
begin
  perform app.uid();
  if p_challenge_slug is not null then
    perform app.fail('unknown_challenge');
  end if;
  select m.id into v_map_id from app.maps m where m.slug = p_map_slug;
  if not found then
    perform app.fail('unknown_map');
  end if;
  if not app.valid_settings(p_settings) then
    perform app.fail('invalid_settings');
  end if;
  return app.handle_json(app.create_game(
    v_map_id, 'classic', p_settings,
    app.deal_locations(v_map_id, (p_settings ->> 'rounds')::numeric::int, '{}')));
end;
$$;
revoke execute on function app.start_game(text, jsonb, text) from public, anon;
grant execute on function app.start_game(text, jsonb, text) to authenticated;

-- One of the caller's games.
create or replace function app.get_game(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return app.handle_json(app.own_game(p_game_id));
end;
$$;
revoke execute on function app.get_game(uuid) from public, anon;
grant execute on function app.get_game(uuid) to authenticated;

-- The round being played. Its clock starts the first time it is fetched.
create or replace function app.get_round(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g app.games := app.own_game(p_game_id);
begin
  if g.status = 'finished' then
    perform app.fail('game_finished');
  end if;
  update app.game_rounds
  set started_at = now()
  where game_id = g.id and round_no = g.current_round and started_at is null;
  return app.round_json(g);
end;
$$;
revoke execute on function app.get_round(uuid) from public, anon;
grant execute on function app.get_round(uuid) to authenticated;

-- Answer the round being played, and finish the game after the last one. Both coordinates null
-- means no guess, and so does a guess more than 2 s after the deadline. A round that was never
-- fetched starts now, so it cannot be late.
create or replace function app.submit_guess(
  p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g app.games := app.own_game_on_round(p_game_id, p_round_no);
  v_has_guess boolean := p_lat is not null or p_lng is not null;
  v_started_at timestamptz;
  v_distance_m float8;
  v_score int;
begin
  -- A pin must be within 1 degree of the All Auckland map. Half a position is not within it.
  if v_has_guess and not exists (
    select from app.maps m
    where m.slug = 'auckland'
      and p_lat between m.south - 1 and m.north + 1
      and p_lng between m.west - 1 and m.east + 1
  ) then
    perform app.fail('invalid_guess');
  end if;

  select coalesce(r.started_at, now()) into v_started_at
  from app.game_rounds r
  where r.game_id = g.id and r.round_no = g.current_round;
  if now() > v_started_at + make_interval(secs => g.time_limit_s + 2) then
    v_has_guess := false;
  end if;

  if v_has_guess then
    select app.haversine_m(l.lat, l.lng, p_lat, p_lng) into v_distance_m
    from app.game_rounds r
    join app.locations l on l.id = r.location_id
    where r.game_id = g.id and r.round_no = g.current_round;
  end if;
  select app.score_for(v_distance_m, m.scale_m) into v_score from app.maps m where m.id = g.map_id;

  update app.game_rounds
  set started_at = v_started_at,
      guess_lat = case when v_has_guess then p_lat end,
      guess_lng = case when v_has_guess then p_lng end,
      distance_m = v_distance_m,
      score = v_score,
      guessed_at = now()
  where game_id = g.id and round_no = g.current_round;
  update app.games
  set total_score = total_score + v_score,
      current_round = least(current_round + 1, rounds)
  where id = g.id;
  if g.current_round = g.rounds then
    perform app.finish_game(g.id);
  end if;

  select * into g from app.games where id = g.id;
  return app.results_json(g) -> (p_round_no - 1);
end;
$$;
revoke execute on function app.submit_guess(uuid, int, float8, float8) from public, anon;
grant execute on function app.submit_guess(uuid, int, float8, float8) to authenticated;

-- Swap the location of the round being played for another and restart its clock, when its panorama
-- does not load. The bad location goes stale: no game draws it until an admin checks it again.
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
begin
  select array_agg(r.location_id), max(r.location_id) filter (where r.round_no = g.current_round)
  into v_used, v_bad
  from app.game_rounds r
  where r.game_id = g.id;

  -- Draw before the bad one goes stale: that can leave the map under its 150 locations.
  update app.game_rounds
  set location_id = (app.deal_locations(g.map_id, 1, v_used))[1],
      heading = floor(random() * 360)::int,
      started_at = now()
  where game_id = g.id and round_no = g.current_round;

  update app.locations set status = 'stale' where id = v_bad and status = 'verified';
  -- Reports at the same time recount one after the other, so that none misses another's change.
  perform from app.maps m where m.kind = 'official' order by m.id for no key update;
  perform app.refresh_map_counts();
  return app.round_json(g);
end;
$$;
revoke execute on function app.report_bad_location(uuid, int) from public, anon;
grant execute on function app.report_bad_location(uuid, int) to authenticated;

-- How a finished game went, with the XP and the new badges it gave.
create or replace function app.get_summary(p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g app.games := app.own_game(p_game_id);
begin
  if g.status <> 'finished' then
    perform app.fail('game_not_finished');
  end if;
  return (app.handle_json(g) - 'status') || jsonb_build_object(
    'total_score', g.total_score,
    'rounds', app.results_json(g),
    'finished_at', g.finished_at,
    'xp_gained', g.xp_awarded,
    'new_badges', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug', b.slug, 'name', b.name, 'description', b.description) order by b.sort), '[]')
      from app.badges b
      where b.slug = any (g.badges_awarded)
    ),
    'streak', g.streak
  );
end;
$$;
revoke execute on function app.get_summary(uuid) from public, anon;
grant execute on function app.get_summary(uuid) to authenticated;

-- The caller's games, newest first: 20 unless asked for another number, and at most 50.
create or replace function app.my_games(p_limit int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'game_id', g.id,
      'map_slug', m.slug,
      'map_name', m.name,
      'mode', g.mode,
      'status', g.status,
      'total_score', g.total_score,
      'round_no', g.current_round,
      'total_rounds', g.rounds,
      'created_at', g.created_at,
      'finished_at', g.finished_at
    ) order by g.created_at desc), '[]')
    from (
      select * from app.games
      where player_id = v_uid
      order by created_at desc
      limit least(greatest(coalesce(p_limit, 20), 0), 50)
    ) g
    join app.maps m on m.id = g.map_id
  );
end;
$$;
revoke execute on function app.my_games(int) from public, anon;
grant execute on function app.my_games(int) to authenticated;

-- API -------------------------------------------------------------------------------------------

create or replace function public.start_game(
  p_map_slug text, p_settings jsonb, p_challenge_slug text default null)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.start_game(p_map_slug, p_settings, p_challenge_slug) $$;
revoke execute on function public.start_game(text, jsonb, text) from public, anon;
grant execute on function public.start_game(text, jsonb, text) to authenticated;

create or replace function public.get_game(p_game_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.get_game(p_game_id) $$;
revoke execute on function public.get_game(uuid) from public, anon;
grant execute on function public.get_game(uuid) to authenticated;

create or replace function public.get_round(p_game_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.get_round(p_game_id) $$;
revoke execute on function public.get_round(uuid) from public, anon;
grant execute on function public.get_round(uuid) to authenticated;

create or replace function public.submit_guess(
  p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.submit_guess(p_game_id, p_round_no, p_lat, p_lng) $$;
revoke execute on function public.submit_guess(uuid, int, float8, float8) from public, anon;
grant execute on function public.submit_guess(uuid, int, float8, float8) to authenticated;

create or replace function public.report_bad_location(p_game_id uuid, p_round_no int)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.report_bad_location(p_game_id, p_round_no) $$;
revoke execute on function public.report_bad_location(uuid, int) from public, anon;
grant execute on function public.report_bad_location(uuid, int) to authenticated;

create or replace function public.get_summary(p_game_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.get_summary(p_game_id) $$;
revoke execute on function public.get_summary(uuid) from public, anon;
grant execute on function public.get_summary(uuid) to authenticated;

create or replace function public.my_games(p_limit int default 20)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.my_games(p_limit) $$;
revoke execute on function public.my_games(int) from public, anon;
grant execute on function public.my_games(int) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
