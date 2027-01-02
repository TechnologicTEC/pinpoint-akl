-- Explorer medals: each player's best round score in every suburb.
--
-- app.record_round stores them as rounds are scored, in solo games and live matches alike. Suburb
-- Streak has no scores, and community maps do not count: a player could put every place on their own
-- map where they know it.

-- Tables ----------------------------------------------------------------------------------------

-- A player's best score in each suburb they have scored in, whether or not it is worth a medal.
create table app.explorer_progress (
  player_id  uuid not null references app.profiles (id) on delete cascade,
  suburb_id  text not null references app.suburbs (id) on delete cascade,
  best_score int not null,
  updated_at timestamptz not null default now(), -- when they reached that score
  primary key (player_id, suburb_id)
);

alter table app.explorer_progress enable row level security;
revoke all on app.explorer_progress from public, anon, authenticated;

-- Medals ----------------------------------------------------------------------------------------

-- The medal that a round score is worth, or null for none.
create or replace function app.medal_for(p_score int)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_score >= 4750 then 'gold'
    when p_score >= 4000 then 'silver'
    when p_score >= 2500 then 'bronze'
  end;
$$;
revoke execute on function app.medal_for(int) from public, anon;

-- Count a round score towards the player's best in the suburb of the location. A score of 0, a
-- location in no suburb and a community map count for nothing, and a best never goes down.
create or replace function app.record_round(
  p_player uuid, p_location_id bigint, p_map_id int, p_score int)
returns void
language sql
set search_path = ''
as $$
  insert into app.explorer_progress as best (player_id, suburb_id, best_score)
  select p_player, l.suburb_id, p_score
  from app.locations l
  join app.maps m on m.id = p_map_id and m.kind = 'official'
  where l.id = p_location_id and l.suburb_id is not null and p_score > 0
  on conflict (player_id, suburb_id) do update
  set best_score = excluded.best_score, updated_at = excluded.updated_at
  where excluded.best_score > best.best_score;
$$;
revoke execute on function app.record_round(uuid, bigint, int, int) from public, anon;

-- Fill the table from the rounds already played, by the rules of app.record_round, and return how
-- many rows changed. A live round counts only once it has resolved: until then it can be restarted.
create or replace function app.backfill_explorer()
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into app.explorer_progress as best (player_id, suburb_id, best_score, updated_at)
  select distinct on (played.player_id, l.suburb_id)
    played.player_id, l.suburb_id, played.score, played.scored_at
  from (
    select g.player_id, g.map_id, r.location_id, r.score, r.guessed_at as scored_at
    from app.game_rounds r
    join app.games g on g.id = r.game_id
    where g.mode <> 'streak' and r.guessed_at is not null
    union all
    select mg.player_id, mt.map_id, mr.location_id, mg.score, mr.resolved_at
    from app.match_guesses mg
    join app.match_rounds mr on mr.match_id = mg.match_id and mr.round_no = mg.round_no
    join app.matches mt on mt.id = mg.match_id
    where mr.resolved_at is not null
  ) played
  join app.maps m on m.id = played.map_id and m.kind = 'official'
  join app.locations l on l.id = played.location_id and l.suburb_id is not null
  where played.score > 0
  order by played.player_id, l.suburb_id, played.score desc, played.scored_at
  on conflict (player_id, suburb_id) do update
  set best_score = excluded.best_score, updated_at = excluded.updated_at
  where excluded.best_score > best.best_score;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function app.backfill_explorer() from public, anon;

-- Scoring rounds --------------------------------------------------------------------------------

-- Answer the round being played, and finish the game after the last one. Both coordinates null
-- means no guess, and so does a guess more than 2 s after the deadline. A round that was never
-- fetched starts now, so it cannot be late. Not for Suburb Streak, which has submit_streak_guess.
-- Now the score counts towards the player's medals at once, whether or not they finish the game.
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
  v_location_id bigint;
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

  select r.location_id, coalesce(r.started_at, now()) into v_location_id, v_started_at
  from app.game_rounds r
  where r.game_id = g.id and r.round_no = g.current_round;
  if now() > v_started_at + make_interval(secs => g.time_limit_s + 2) then
    v_has_guess := false;
  end if;

  if v_has_guess then
    select app.haversine_m(l.lat, l.lng, p_lat, p_lng) into v_distance_m
    from app.locations l
    where l.id = v_location_id;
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
  perform app.record_round(g.player_id, v_location_id, g.map_id, v_score);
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

-- Close the round being guessed: score it, apply the mode's rules, then show its results for 8 s. If
-- it was the last round the match is settled already, and the final standings follow the results. Two
-- rounds running without a single guess mean that everyone has gone: that ends the match at once.
-- Now every guess counts towards its player's medals, also that of a player who has left since.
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
  -- In the order of the players, so that two matches with players in common cannot deadlock.
  perform app.record_round(g.player_id, r.location_id, m.map_id, g.score)
  from app.match_guesses g
  join app.match_rounds r on r.match_id = g.match_id and r.round_no = g.round_no
  where g.match_id = m.id and g.round_no = m.round_no
  order by g.player_id;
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

-- JSON shapes -----------------------------------------------------------------------------------

-- A profile as `viewer` may see it, or null when there is none with that id. Now with how many medals
-- of each kind the player holds; a suburb counts once, for its best.
-- best_score is from official maps: a maker knows every place on their own.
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
    'created_at', p.created_at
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

-- Rules behind the API --------------------------------------------------------------------------

-- How a finished game went, with the XP and the new badges it gave. Now with the medals its rounds
-- were worth: the best in each suburb, in the order the game reached the suburbs.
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
    'streak', g.streak,
    'medals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'suburb_name', best.name, 'medal', app.medal_for(best.score)) order by best.round_no), '[]')
      from (
        select s.name, max(r.score) as score, min(r.round_no) as round_no
        from app.game_rounds r
        join app.locations l on l.id = r.location_id
        join app.suburbs s on s.id = l.suburb_id
        join app.maps m on m.id = g.map_id and m.kind = 'official'
        where r.game_id = g.id
        group by s.id
      ) best
      where app.medal_for(best.score) is not null
    )
  );
end;
$$;
revoke execute on function app.get_summary(uuid) from public, anon;
grant execute on function app.get_summary(uuid) to authenticated;

-- The caller's best score in each suburb, and the suburbs where there is a place to play: those with
-- a verified location of the official pool.
create or replace function app.explorer_progress()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
begin
  return jsonb_build_object(
    'suburbs', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'suburb_id', e.suburb_id, 'best_score', e.best_score) order by e.suburb_id), '[]')
      from app.explorer_progress e
      where e.player_id = v_uid
    ),
    'available', (
      select coalesce(jsonb_agg(distinct l.suburb_id), '[]')
      from app.locations l
      where l.source = 'pool' and l.status = 'verified' and l.suburb_id is not null
    )
  );
end;
$$;
revoke execute on function app.explorer_progress() from public, anon;
grant execute on function app.explorer_progress() to authenticated;

-- API -------------------------------------------------------------------------------------------

create or replace function public.explorer_progress()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.explorer_progress() $$;
revoke execute on function public.explorer_progress() from public, anon;
grant execute on function public.explorer_progress() to authenticated;

-- Medals for everything played before this.
select app.backfill_explorer();

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
