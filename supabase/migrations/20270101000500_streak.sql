-- Suburb Streak, and the daily purge of idle guests.
--
-- A streak is a game with no set number of rounds. Each round is answered by naming the suburb: the
-- pin may be anywhere in it. A right answer deals another round, and the first wrong one ends the game.

-- How many of a game's locations its player has reported as bad.
alter table app.games add column if not exists bad_reports int not null default 0;

-- Helpers ---------------------------------------------------------------------------------------

-- Whether a pin is within 1 degree of the All Auckland map. Half a position is not within it.
create or replace function app.valid_pin(lat float8, lng float8)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select from app.maps m
    where m.slug = 'auckland'
      and valid_pin.lat between m.south - 1 and m.north + 1
      and valid_pin.lng between m.west - 1 and m.east + 1
  );
$$;
revoke execute on function app.valid_pin(float8, float8) from public, anon;

-- Every ring of a suburb's outline as a list of points, simplified to about 10 m. The few outlines
-- that still have over 500 points, all of them large, are simplified to about 30 m.
create or replace function app.suburb_paths(geom extensions.geometry)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with fine as (
    select extensions.ST_SimplifyPreserveTopology(geom, 0.0001) as outline
  ), simple as (
    select case
      when extensions.ST_NPoints(outline) <= 500 then outline
      else extensions.ST_SimplifyPreserveTopology(geom, 0.0003)
    end as outline
    from fine
  )
  select jsonb_agg((
    select jsonb_agg(jsonb_build_object('lat', p.point -> 1, 'lng', p.point -> 0) order by p.n)
    from jsonb_array_elements(ring) with ordinality as p (point, n)
  ))
  from simple,
    -- Simplifying turns a multipolygon of one part into a polygon; ST_Multi turns it back.
    jsonb_array_elements(
      extensions.ST_AsGeoJSON(extensions.ST_Multi(outline), 6)::jsonb -> 'coordinates') as part,
    jsonb_array_elements(part) as ring;
$$;
revoke execute on function app.suburb_paths(extensions.geometry) from public, anon;

-- Finishing a game ------------------------------------------------------------------------------

-- Finish a game whose last round is answered: give its player the XP and badges it earned, and
-- count a daily towards their daily streak. A Suburb Streak game gives 25 XP for each right suburb
-- and can raise the player's best streak. The caller holds the game's lock and has checked that it is
-- still active, so this runs once per game.
create or replace function app.finish_game(p_game_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  g app.games;
  v_badges text[] := '{}';
  v_daily_date date;
  v_daily_streak int;
begin
  update app.games
  set status = 'finished', finished_at = now(),
      xp_awarded = case when mode = 'streak' then 25 * streak else floor(total_score / 100) end
  where id = p_game_id
  returning * into g;
  update app.profiles
  set xp = xp + g.xp_awarded,
      best_streak = greatest(best_streak, g.streak), -- ignores the null of other games
      last_seen_at = now()
  where id = g.player_id;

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
  -- Without the coalesce, the null of other games would not stop the badge from being awarded.
  if coalesce(g.streak, 0) >= 10 and app.award_badge(g.player_id, 'streak_10') then
    v_badges := v_badges || 'streak_10'::text;
  end if;

  -- A daily counts for its own date, so a game that runs past midnight keeps the streak going. Older
  -- dailies can still be played from their links but do not count, or seven could be played in a row
  -- in one sitting.
  select c.daily_date into v_daily_date from app.challenges c where c.id = g.challenge_id;
  if v_daily_date >= (now() at time zone 'Pacific/Auckland')::date - 1 then
    update app.profiles
    set daily_streak = case when daily_last = v_daily_date - 1 then daily_streak + 1 else 1 end,
        daily_last = v_daily_date
    where id = g.player_id and (daily_last is null or daily_last < v_daily_date)
    returning daily_streak into v_daily_streak;
    if coalesce(v_daily_streak, 0) >= 7 and app.award_badge(g.player_id, 'daily_7') then
      v_badges := v_badges || 'daily_7'::text;
    end if;
  end if;
  update app.games set badges_awarded = v_badges where id = g.id;
end;
$$;
revoke execute on function app.finish_game(uuid) from public, anon;

-- Rules behind the API --------------------------------------------------------------------------

-- Start a Suburb Streak on a map, with its first round.
create or replace function app.start_streak(p_map_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_map_id int;
begin
  perform app.uid();
  select m.id into v_map_id from app.maps m where m.slug = p_map_slug;
  if not found then
    perform app.fail('unknown_map');
  end if;
  return app.handle_json(app.create_game(
    v_map_id, 'streak', '{"movement": "move", "time_limit_s": null, "rounds": 0}',
    app.deal_locations(v_map_id, 1, '{}', true)));
end;
$$;
revoke execute on function app.start_streak(text) from public, anon;
grant execute on function app.start_streak(text) to authenticated;

-- Answer the round being played in a Suburb Streak. The suburb at the pin must be the suburb of the
-- location. A right answer deals the next round; the game ends on a wrong one, or when the map has no
-- location left to deal.
create or replace function app.submit_streak_guess(
  p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g app.games := app.own_game(p_game_id);
  r app.game_rounds;
  l app.locations;
  v_guess_suburb text;
  v_correct boolean;
  v_streak int;
  v_next bigint;
begin
  if g.mode <> 'streak' then
    perform app.fail('invalid_settings');
  end if;
  g := app.own_game_on_round(p_game_id, p_round_no);
  if not app.valid_pin(p_lat, p_lng) then
    perform app.fail('invalid_guess');
  end if;
  select * into r from app.game_rounds where game_id = g.id and round_no = g.current_round;
  -- No one can have seen a round that was never fetched, so a guess at it must not end the streak.
  if r.started_at is null then
    perform app.fail('wrong_round');
  end if;

  select * into l from app.locations where id = r.location_id;
  v_guess_suburb := app.suburb_at(p_lat, p_lng);
  v_correct := coalesce(v_guess_suburb = l.suburb_id, false);
  v_streak := g.current_round - 1 + v_correct::int; -- every round before this one was right
  update app.game_rounds
  set guess_lat = p_lat,
      guess_lng = p_lng,
      guess_suburb_id = v_guess_suburb,
      distance_m = app.haversine_m(l.lat, l.lng, p_lat, p_lng),
      score = 0,
      guessed_at = now()
  where game_id = g.id and round_no = g.current_round;

  if v_correct then
    begin
      v_next := (app.deal_locations(
        g.map_id, 1,
        array(select gr.location_id from app.game_rounds gr where gr.game_id = g.id), true))[1];
    exception when raise_exception then
      v_next := null; -- no_locations
    end;
  end if;
  if v_next is not null then
    insert into app.game_rounds (game_id, round_no, location_id, heading)
    values (g.id, g.current_round + 1, v_next, floor(random() * 360)::int);
    update app.games set streak = v_streak, current_round = current_round + 1 where id = g.id;
  else
    update app.games set streak = v_streak where id = g.id;
    perform app.finish_game(g.id);
  end if;

  return jsonb_build_object(
    'round_no', r.round_no,
    'correct', v_correct,
    'actual', jsonb_build_object('lat', l.lat, 'lng', l.lng),
    'guess', jsonb_build_object('lat', p_lat, 'lng', p_lng),
    'actual_suburb', (
      select jsonb_build_object('id', s.id, 'name', s.name, 'paths', app.suburb_paths(s.geom))
      from app.suburbs s
      where s.id = l.suburb_id
    ),
    'guess_suburb', (
      select jsonb_build_object('id', s.id, 'name', s.name)
      from app.suburbs s
      where s.id = v_guess_suburb
    ),
    'streak', v_streak,
    'finished', v_next is null,
    'best_streak', (select p.best_streak from app.profiles p where p.id = g.player_id)
  );
end;
$$;
revoke execute on function app.submit_streak_guess(uuid, int, float8, float8) from public, anon;
grant execute on function app.submit_streak_guess(uuid, int, float8, float8) to authenticated;

-- Answer the round being played, and finish the game after the last one. Both coordinates null
-- means no guess, and so does a guess more than 2 s after the deadline. A round that was never
-- fetched starts now, so it cannot be late. Not for Suburb Streak, which has submit_streak_guess.
create or replace function app.submit_guess(
  p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g app.games := app.own_game(p_game_id);
  v_has_guess boolean := p_lat is not null or p_lng is not null;
  v_started_at timestamptz;
  v_distance_m float8;
  v_score int;
begin
  if g.mode = 'streak' then
    perform app.fail('invalid_settings');
  end if;
  g := app.own_game_on_round(p_game_id, p_round_no);
  if v_has_guess and not app.valid_pin(p_lat, p_lng) then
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
-- does not load. In a Suburb Streak the new location is in a suburb too.
--
-- A game allows three reports: a player could otherwise swap every place they do not know. A location
-- that was rejected after it was dealt has no panorama left, so swapping it is free.
--
-- The bad location goes stale: no game draws it until an admin checks it again. That takes it from
-- everyone, so one player can do it only ten times in any 24 hours, and only from a game started in
-- that time. Past that the round is still swapped.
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
    -- Reports at the same time count one after the other, so that together they cannot pass the limit.
    perform from app.profiles p where p.id = g.player_id for no key update;
    select g.created_at > now() - interval '24 hours' and coalesce(sum(o.bad_reports), 0) < 10
    into v_trusted
    from app.games o
    where o.player_id = g.player_id and o.created_at > now() - interval '24 hours';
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

-- The guest purge -------------------------------------------------------------------------------

-- Delete the guests who have been idle for 90 days and never finished a game, and return how many.
-- Idle means no game finished and none started in that time. Admins are never deleted.
-- Their profiles and unfinished games go with them.
create or replace function app.purge_idle_guests()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  delete from auth.users u
  using app.profiles p
  where p.id = u.id
    and u.is_anonymous
    and not p.is_admin
    and p.last_seen_at < now() - interval '90 days'
    and not exists (
      select from app.games g
      where g.player_id = p.id
        and (g.status = 'finished' or g.created_at > now() - interval '90 days')
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function app.purge_idle_guests() from public, anon;

-- Run the purge every day at 15:00 UTC, the small hours in Auckland. Scheduling the same name again
-- replaces the job.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('purge-idle-guests', '0 15 * * *', 'select app.purge_idle_guests()');
exception when others then
  raise notice 'The guest purge is not scheduled: %', sqlerrm;
end;
$$;

-- API -------------------------------------------------------------------------------------------

create or replace function public.start_streak(p_map_slug text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.start_streak(p_map_slug) $$;
revoke execute on function public.start_streak(text) from public, anon;
grant execute on function public.start_streak(text) to authenticated;

create or replace function public.submit_streak_guess(
  p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.submit_streak_guess(p_game_id, p_round_no, p_lat, p_lng) $$;
revoke execute on function public.submit_streak_guess(uuid, int, float8, float8) from public, anon;
grant execute on function public.submit_streak_guess(uuid, int, float8, float8) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
