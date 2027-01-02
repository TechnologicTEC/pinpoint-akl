-- Community maps: players make maps of their own, publish them, and play them in every solo and party
-- mode.
--
-- A community map is a row of app.maps with its own places in app.locations, so the code that deals
-- rounds on the official maps deals these too. Only its maker can change it, and only while it is a
-- draft. What is already under way never depends on that: a game, a match or a challenge link keeps
-- its map and its places until app.purge_maps finds that nothing refers to them.
--
-- Lock order here: lobby, match, game, location, map, profile.

-- Tables ----------------------------------------------------------------------------------------

alter table app.maps
  add column published_at timestamptz, -- when it was first published; community maps only
  add column created_at timestamptz not null default now(),
  add column removed_at timestamptz; -- deleted by its maker: nobody can find it or start a game on it
create index maps_owner_idx on app.maps (owner);

-- Who added a place to a community map, for the daily limit: a place that is taken off its map again
-- still counts. checked_at is when they added it.
alter table app.locations
  add column added_by uuid references app.profiles (id) on delete set null;
create index locations_added_by_idx on app.locations (added_by, checked_at)
  where added_by is not null;

-- Who likes each community map.
create table app.map_likes (
  map_id    int not null references app.maps (id) on delete cascade,
  player_id uuid not null references app.profiles (id) on delete cascade,
  liked_at  timestamptz not null default now(),
  primary key (map_id, player_id)
);
create index map_likes_player_idx on app.map_likes (player_id);

-- Who has finished a game or match on each community map, apart from its maker.
create table app.map_players (
  map_id    int not null references app.maps (id) on delete cascade,
  player_id uuid not null references app.profiles (id) on delete cascade,
  primary key (map_id, player_id)
);
create index map_players_player_idx on app.map_players (player_id);

-- Who has reported each community place as bad, and when they last did.
create table app.location_reports (
  location_id bigint not null references app.locations (id) on delete cascade,
  player_id   uuid not null references app.profiles (id) on delete cascade,
  reported_at timestamptz not null default now(),
  primary key (location_id, player_id)
);
create index location_reports_player_idx on app.location_reports (player_id);

-- For app.purge_maps, which asks whether any round is at a place.
create index game_rounds_location_idx on app.game_rounds (location_id);
create index match_rounds_location_idx on app.match_rounds (location_id);

alter table app.map_likes enable row level security;
alter table app.map_players enable row level security;
alter table app.location_reports enable row level security;

revoke all on app.map_likes, app.map_players, app.location_reports
  from public, anon, authenticated;

-- Which maps can be played ----------------------------------------------------------------------

-- How many verified locations a map needs to be played.
create or replace function app.min_locations(p_kind text)
returns int
language sql
immutable
set search_path = ''
as $$
  select case p_kind when 'official' then 150 else 5 end;
$$;
revoke execute on function app.min_locations(text) from public, anon;

-- Whether a new game can start on a map. A community map must be published too.
create or replace function app.is_online(m app.maps)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select m.location_count >= app.min_locations(m.kind)
    and (m.kind = 'official' or (m.published and m.removed_at is null));
$$;
revoke execute on function app.is_online(app.maps) from public, anon;

-- The map with this slug, which must be one that a new game can start on.
create or replace function app.playable_map(p_slug text)
returns app.maps
language plpgsql
stable
set search_path = ''
as $$
declare
  m app.maps;
begin
  select * into m
  from app.maps
  where slug = p_slug and (kind = 'official' or (published and removed_at is null));
  if not found then
    perform app.fail('unknown_map');
  end if;
  if not app.is_online(m) then
    perform app.fail('no_locations');
  end if;
  return m;
end;
$$;
revoke execute on function app.playable_map(text) from public, anon;

-- Counting places -------------------------------------------------------------------------------

-- How many verified locations are on a map.
create or replace function app.count_verified(p_map_id int)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int
  from app.map_locations ml
  join app.locations l on l.id = ml.location_id
  where ml.map_id = p_map_id and l.status = 'verified';
$$;
revoke execute on function app.count_verified(int) from public, anon;

-- Recount the verified locations of every map. Changes made at the same time recount one after the
-- other, so that none misses another's. Taking the maps in order keeps them from deadlock. Now with
-- the community maps, as the pool page checks their stale places again too.
create or replace function app.refresh_map_counts()
returns void
language sql
set search_path = ''
as $$
  select from app.maps m order by m.id for no key update;
  update app.maps m
  set location_count = counted.verified
  from (select o.id, app.count_verified(o.id) as verified from app.maps o) counted
  where counted.id = m.id and counted.verified <> m.location_count;
$$;
revoke execute on function app.refresh_map_counts() from public, anon;

-- As refresh_map_counts, for only the maps that a location is on.
create or replace function app.refresh_location_maps(p_location_id bigint)
returns void
language sql
set search_path = ''
as $$
  select from app.maps m
  where m.id in (select ml.map_id from app.map_locations ml where ml.location_id = p_location_id)
  order by m.id
  for no key update;
  update app.maps m
  set location_count = app.count_verified(m.id)
  where m.id in (select ml.map_id from app.map_locations ml where ml.location_id = p_location_id);
$$;
revoke execute on function app.refresh_location_maps(bigint) from public, anon;

-- Names and descriptions ------------------------------------------------------------------------

-- Whether a text that players write about a map is p_min to p_max characters on one line, with no web
-- address and no blocked word, however the word is spaced or punctuated.
create or replace function app.valid_map_text(p_text text, p_min int, p_max int)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_text is not null
    and char_length(p_text) between p_min and p_max
    and p_text !~ '[\n\r\v\f\u0085\u2028\u2029]'
    and strpos(p_text, '://') = 0
    and not exists (
      select from app.blocked_words b
      where strpos(regexp_replace(lower(p_text), '[^[:alnum:]]', '', 'g'), b.word) > 0
    );
$$;
revoke execute on function app.valid_map_text(text, int, int) from public, anon;

-- Fail unless a map may have this name and description. A name is 3 to 40 letters (any script), digits,
-- single inner spaces and a few marks, and like a nickname has no letters that show as nothing.
create or replace function app.check_map_texts(p_name text, p_description text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not app.valid_map_text(p_name, 3, 40)
    or p_name !~ '^[[:alnum:]''&,.!-]+( [[:alnum:]''&,.!-]+)*$'
    or p_name ~ '[\u115F\u1160\u3164\uFFA0]'
    or not app.valid_map_text(p_description, 0, 140) then
    perform app.fail('invalid_name');
  end if;
end;
$$;
revoke execute on function app.check_map_texts(text, text) from public, anon;

-- The maker's own maps --------------------------------------------------------------------------

-- The caller's map with this slug, locked until the transaction ends.
create or replace function app.own_map(p_slug text)
returns app.maps
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  m app.maps;
begin
  select * into m
  from app.maps
  where slug = p_slug and owner = v_uid and kind = 'community' and removed_at is null
  for no key update;
  if not found then
    perform app.fail('unknown_map');
  end if;
  return m;
end;
$$;
revoke execute on function app.own_map(text) from public, anon;

-- As own_map, for a map that can be changed: one that is not published.
create or replace function app.own_draft(p_slug text)
returns app.maps
language plpgsql
set search_path = ''
as $$
declare
  m app.maps := app.own_map(p_slug);
begin
  if m.published then
    perform app.fail('map_published');
  end if;
  return m;
end;
$$;
revoke execute on function app.own_draft(text) from public, anon;

-- Set a map's bounds to the rectangle around its places, and its scale to the diagonal. A rectangle with
-- a diagonal under 2,000 m is widened to that, by the same distance on every side: otherwise a guess one
-- street away would score nothing. One still under 1,000 m wide or high, as of places along one straight
-- road, is widened to that: a map with no width has nowhere to put a pin.
create or replace function app.set_map_bounds(p_map_id int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  c_min_diagonal constant float8 := 2000;
  c_min_side constant float8 := 1000;
  c_earth_radius constant float8 := 6371008.8; -- as in app.haversine_m
  b record;
  v_mid_lat float8;
  v_width float8;
  v_height float8;
  v_pad float8 := 0; -- metres
  v_pad_lat float8;
  v_pad_lng float8;
begin
  select min(l.lat) as south, min(l.lng) as west, max(l.lat) as north, max(l.lng) as east into b
  from app.map_locations ml
  join app.locations l on l.id = ml.location_id
  where ml.map_id = p_map_id;
  v_mid_lat := (b.south + b.north) / 2;
  v_width := app.haversine_m(v_mid_lat, b.west, v_mid_lat, b.east);
  v_height := app.haversine_m(b.south, b.west, b.north, b.west);

  -- The pad p solves (width + 2p)^2 + (height + 2p)^2 = diagonal^2.
  if v_width ^ 2 + v_height ^ 2 < c_min_diagonal ^ 2 then
    v_pad := (sqrt(2 * c_min_diagonal ^ 2 - (v_width - v_height) ^ 2) - (v_width + v_height)) / 4;
  end if;
  v_pad_lat := degrees(greatest(v_pad, (c_min_side - v_height) / 2) / c_earth_radius);
  v_pad_lng := degrees(
    greatest(v_pad, (c_min_side - v_width) / 2) / (c_earth_radius * cos(radians(v_mid_lat))));
  update app.maps
  set south = b.south - v_pad_lat,
      west = b.west - v_pad_lng,
      north = b.north + v_pad_lat,
      east = b.east + v_pad_lng,
      scale_m = greatest(c_min_diagonal, app.haversine_m(
        b.south - v_pad_lat, b.west - v_pad_lng, b.north + v_pad_lat, b.east + v_pad_lng))
  where id = p_map_id;
end;
$$;
revoke execute on function app.set_map_bounds(int) from public, anon;

-- JSON shapes -----------------------------------------------------------------------------------

-- A map as the API returns it. Now with its kind, and online by the rule for that kind.
create or replace function app.map_json(m app.maps)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', m.slug,
    'name', m.name,
    'description', m.description,
    'bounds', jsonb_build_object(
      'south', m.south, 'west', m.west, 'north', m.north, 'east', m.east),
    'scale_m', m.scale_m,
    'location_count', m.location_count,
    'kind', m.kind,
    'online', app.is_online(m)
  );
$$;
revoke execute on function app.map_json(app.maps) from public, anon;

-- A community map as `viewer` sees it. The author is null once their account has gone.
create or replace function app.community_map_json(m app.maps, viewer uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.map_json(m) || jsonb_build_object(
    'author', (
      select jsonb_build_object('player_id', p.id, 'nickname', p.nickname)
      from app.profiles p
      where p.id = m.owner
    ),
    'plays', m.plays,
    'likes', m.likes,
    'liked', exists (
      select from app.map_likes ml where ml.map_id = m.id and ml.player_id = viewer
    ),
    'is_mine', coalesce(m.owner = viewer, false),
    'published', m.published,
    'published_at', m.published_at,
    'created_at', m.created_at
  );
$$;
revoke execute on function app.community_map_json(app.maps, uuid) from public, anon;

-- A place of a map as its maker sees it. One that was found to have no panorama any more is as useless
-- as one waiting for another check, so it is stale here too. The panorama ID is never shown.
create or replace function app.place_json(l app.locations)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', l.id,
    'lat', l.lat,
    'lng', l.lng,
    'suburb_name', (select s.name from app.suburbs s where s.id = l.suburb_id),
    'stale', l.status <> 'verified'
  );
$$;
revoke execute on function app.place_json(app.locations) from public, anon;

-- Dealing places --------------------------------------------------------------------------------

-- Draw p_count verified locations of a map at random, none of them in p_exclude, and only ones in
-- a suburb when p_need_suburb is set. The map must have enough of them to be played at all: 150, or 5 on
-- a community map.
create or replace function app.deal_locations(
  p_map_id int, p_count int, p_exclude bigint[], p_need_suburb boolean default false)
returns bigint[]
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
begin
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

  if app.count_verified(p_map_id) < (
    select app.min_locations(m.kind) from app.maps m where m.id = p_map_id
  ) or coalesce(cardinality(v_ids), 0) < p_count then
    perform app.fail('no_locations');
  end if;
  return v_ids;
end;
$$;
revoke execute on function app.deal_locations(int, int, bigint[], boolean) from public, anon;

-- Draw a location to put in the place of a bad one. Best is a verified one of the map that is not in
-- p_used. When none is left, one of p_used is played again, which a small map needs: also one that has
-- been taken off the map since, as this game was dealt it. Never one of p_bad. Unlike deal_locations
-- this does not ask how many the map has: it is for a round under way.
create or replace function app.deal_replacement(
  p_map_id int, p_used bigint[], p_bad bigint[], p_need_suburb boolean)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  select l.id into v_id
  from app.locations l
  where (
      l.id = any (p_used)
      or l.id in (select ml.location_id from app.map_locations ml where ml.map_id = p_map_id)
    )
    and l.status = 'verified'
    and l.id <> all (p_bad)
    and (l.suburb_id is not null or not p_need_suburb)
  order by l.id = any (p_used), random()
  limit 1;
  if not found then
    perform app.fail('no_locations');
  end if;
  return v_id;
end;
$$;
revoke execute on function app.deal_replacement(int, bigint[], bigint[], boolean) from public, anon;

-- Bad places ------------------------------------------------------------------------------------

-- Remember that a player reported a place of a community map. Official locations need no such record:
-- one report is enough there.
create or replace function app.add_location_report(p_location_id bigint, p_player uuid)
returns void
language sql
set search_path = ''
as $$
  insert into app.location_reports (location_id, player_id)
  select l.id, p_player
  from app.locations l
  where l.id = p_location_id and l.source = 'community'
  on conflict (location_id, player_id) do update set reported_at = excluded.reported_at;
$$;
revoke execute on function app.add_location_report(bigint, uuid) from public, anon;

-- Make a location stale because a player has just reported it: no game draws it until an admin checks it
-- again. One player can do that only ten times in any 24 hours, solo games and live matches together.
--
-- A place of a community map goes stale only once its maker or two different players have reported it
-- since it was last checked. Two reports at the same time run one after the other, so that the later
-- one counts both. Call this after add_location_report, and before the report counts for the limit.
create or replace function app.mark_stale(p_location_id bigint, p_player uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  l app.locations;
begin
  select * into l from app.locations where id = p_location_id for no key update;
  -- The maps before the profile, which may_mark_stale locks.
  perform from app.maps m
  where m.id in (select ml.map_id from app.map_locations ml where ml.location_id = l.id)
  order by m.id
  for no key update;
  if not app.may_mark_stale(p_player) or l.status <> 'verified' then
    return;
  end if;
  if l.source = 'community'
    and not exists (
      select from app.map_locations ml
      join app.maps m on m.id = ml.map_id
      where ml.location_id = l.id and m.owner = p_player
    )
    and (
      select count(*) from app.location_reports lr
      where lr.location_id = l.id and lr.reported_at >= l.checked_at
    ) < 2 then
    return;
  end if;
  update app.locations set status = 'stale' where id = l.id;
  perform app.refresh_location_maps(l.id);
end;
$$;
revoke execute on function app.mark_stale(bigint, uuid) from public, anon;

-- Swap the location of the round being played for another and restart its clock, when its panorama
-- does not load. In a Suburb Streak the new location is in a suburb too.
--
-- A game allows three reports: a player could otherwise swap every place they do not know. A location
-- that was rejected after it was dealt has no panorama left, so swapping it is free.
--
-- app.mark_stale decides whether the bad location goes stale, which takes it from everyone. Its limit
-- counts a report from the start of its game, so only a game started in the last 24 hours can do that.
-- Past the limit the round is still swapped.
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
  v_location_id bigint;
begin
  select array_agg(r.location_id), max(r.location_id) filter (where r.round_no = g.current_round)
  into v_used, v_bad
  from app.game_rounds r
  where r.game_id = g.id;

  if exists (select from app.locations l where l.id = v_bad and l.status <> 'rejected') then
    if g.bad_reports >= 3 then
      perform app.fail('rate_limited');
    end if;
    perform app.add_location_report(v_bad, g.player_id);
    if g.created_at > now() - interval '24 hours' then
      perform app.mark_stale(v_bad, g.player_id);
    end if;
    update app.games set bad_reports = bad_reports + 1 where id = g.id;
  end if;

  -- A place this game has swapped out is no longer one of its rounds, but must not come back. The
  -- player's reports since the game began include all of those.
  v_location_id := app.deal_replacement(
    g.map_id, v_used,
    v_bad || array(
      select lr.location_id
      from app.location_reports lr
      where lr.player_id = g.player_id and lr.reported_at >= g.created_at
    ),
    g.mode = 'streak');
  update app.game_rounds
  set location_id = v_location_id,
      heading = floor(random() * 360)::int,
      started_at = now()
  where game_id = g.id and round_no = g.current_round;
  return app.round_json(g);
end;
$$;
revoke execute on function app.report_bad_location(uuid, int) from public, anon;
grant execute on function app.report_bad_location(uuid, int) to authenticated;

-- Answer the round being played in a Suburb Streak. The suburb at the pin must be the suburb of the
-- location. A right answer deals the next round; the game ends on a wrong one, or when the map has no
-- location left to deal. A place the game has swapped out is never dealt: on a community map one
-- report can leave it verified, and it is no longer one of the game's rounds. The player's reports
-- since the game began include all of those, as in app.report_bad_location.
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
        array(
          select gr.location_id from app.game_rounds gr where gr.game_id = g.id
          union
          select lr.location_id
          from app.location_reports lr
          where lr.player_id = g.player_id and lr.reported_at >= g.created_at
        ), true))[1];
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

-- Restart the round being played at another location, for everyone, when its panorama does not load.
-- The guesses made so far are dropped. At most twice a round, and three times a match for each player,
-- as in a solo game: a player could otherwise undo every round that goes against them.
--
-- Everyone's panorama fails at about the same moment, so several players report the same location one
-- after another. In the 3 s after a restart, only the player who caused it has certainly seen the new
-- location: a report from anyone else is about the old one and changes nothing.
--
-- app.mark_stale decides whether the bad location goes stale, which takes it from everyone. Past its
-- limit the round still restarts.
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

  -- Before this report is added to those that the limit of mark_stale counts.
  perform app.add_location_report(r.location_id, v_uid);
  perform app.mark_stale(r.location_id, v_uid);
  insert into app.match_reports (match_id, round_no, location_id, player_id)
  values (m.id, r.round_no, r.location_id, v_uid);
  v_next := app.deal_replacement(
    m.map_id,
    array(select o.location_id from app.match_rounds o where o.match_id = m.id),
    array(select b.location_id from app.match_reports b where b.match_id = m.id),
    m.mode = 'survival');

  delete from app.match_guesses where match_id = m.id and round_no = r.round_no;
  update app.match_rounds
  set location_id = v_next,
      heading = floor(random() * 360)::int,
      started_at = now(),
      deadline = app.round_deadline(m),
      first_guess_at = null,
      swaps = swaps + 1
  where match_id = m.id and round_no = r.round_no;

  perform app.touch_lobby(m.lobby_id);
  return app.state_json(m.lobby_id);
end;
$$;
revoke execute on function app.match_report_bad(uuid, int) from public, anon;
grant execute on function app.match_report_bad(uuid, int) to authenticated;

-- Finishing games and matches -------------------------------------------------------------------

-- Count players who have finished a game or match towards a community map's plays: each player once, and
-- not its maker. It changes nothing for an official map, whose row every game would have to wait for.
create or replace function app.add_map_players(p_map_id int, p_players uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select m.owner into v_owner
  from app.maps m
  where m.id = p_map_id and m.kind = 'community'
  for no key update;
  if not found then
    return;
  end if;
  insert into app.map_players (map_id, player_id)
  select p_map_id, p.player_id
  from unnest(p_players) as p (player_id)
  where p.player_id is distinct from v_owner
  on conflict do nothing;
  if found then
    update app.maps
    set plays = (select count(*) from app.map_players mp where mp.map_id = p_map_id)
    where id = p_map_id;
  end if;
end;
$$;
revoke execute on function app.add_map_players(int, uuid[]) from public, anon;

-- Finish a game whose last round is answered: give its player the XP and badges it earned, and
-- count a daily towards their daily streak. A Suburb Streak game gives 25 XP for each right suburb
-- and can raise the player's best streak. The caller holds the game's lock and has checked that it is
-- still active, so this runs once per game.
--
-- On a community map a game gives its XP and the first_game badge, but no badge for a score or a streak
-- and no best streak: a player could put every place where they know it. It counts towards the map's
-- plays instead.
create or replace function app.finish_game(p_game_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  g app.games;
  v_official boolean;
  v_badges text[] := '{}';
  v_daily_date date;
  v_daily_streak int;
begin
  update app.games
  set status = 'finished', finished_at = now(),
      xp_awarded = case when mode = 'streak' then 25 * streak else floor(total_score / 100) end
  where id = p_game_id
  returning * into g;
  select m.kind = 'official' into v_official from app.maps m where m.id = g.map_id;
  perform app.add_map_players(g.map_id, array[g.player_id]);
  update app.profiles
  set xp = xp + g.xp_awarded,
      -- greatest() ignores the null of other games.
      best_streak = case
        when v_official then greatest(best_streak, g.streak)
        else best_streak
      end,
      last_seen_at = now()
  where id = g.player_id;

  if app.award_badge(g.player_id, 'first_game') then
    v_badges := v_badges || 'first_game'::text;
  end if;
  if v_official
    and exists (select from app.game_rounds r where r.game_id = g.id and r.score = 5000)
    and app.award_badge(g.player_id, 'perfect_round') then
    v_badges := v_badges || 'perfect_round'::text;
  end if;
  if v_official and g.rounds = 5 and g.total_score >= 20000
    and app.award_badge(g.player_id, 'big_game') then
    v_badges := v_badges || 'big_game'::text;
  end if;
  -- Without the coalesce, the null of other games would not stop the badge from being awarded.
  if v_official and coalesce(g.streak, 0) >= 10
    and app.award_badge(g.player_id, 'streak_10') then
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

-- Settle a match as 'finished' or 'abandoned', once. One in which nobody has made a guess is always
-- abandoned: nobody has won it. A finished one ranks its players and gives 100 XP to each who did not
-- leave, eliminated or not, and 100 more and the first_win badge to the winners. Nothing that players
-- do afterwards changes that. On a community map those who did not leave also count towards its plays.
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
    -- This locks the map, so it comes before the profiles.
    perform app.add_map_players(m.map_id, array(
      select mp.player_id
      from app.match_players mp
      where mp.match_id = m.id and mp.left_at is null
    ));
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

-- Starting games on any map ---------------------------------------------------------------------

-- Start a classic game on a map. With a challenge slug, return the caller's game on that challenge
-- instead, started now if they have none; the challenge gives the map and settings. A challenge can be
-- played whatever has become of its map since.
create or replace function app.start_game(
  p_map_slug text, p_settings jsonb, p_challenge_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  m app.maps;
  c app.challenges;
  g app.games;
begin
  if p_challenge_slug is not null then
    c := app.challenge_by_slug(p_challenge_slug);
    -- Two starts at once run one after the other, so the second finds the first one's game.
    perform from app.profiles p where p.id = v_uid for no key update;
    select * into g from app.games where challenge_id = c.id and player_id = v_uid;
    if not found then
      g := app.create_game(
        c.map_id, case when c.daily_date is null then 'challenge' else 'daily' end,
        jsonb_build_object(
          'movement', c.movement, 'time_limit_s', c.time_limit_s, 'rounds', c.rounds),
        c.location_ids, c.id);
    elsif g.status = 'finished' then
      perform app.fail('already_played');
    end if;
    return app.handle_json(g);
  end if;

  m := app.playable_map(p_map_slug);
  if not app.valid_settings(p_settings) then
    perform app.fail('invalid_settings');
  end if;
  return app.handle_json(app.create_game(
    m.id, 'classic', p_settings,
    app.deal_locations(m.id, (p_settings ->> 'rounds')::numeric::int, '{}')));
end;
$$;
revoke execute on function app.start_game(text, jsonb, text) from public, anon;
grant execute on function app.start_game(text, jsonb, text) to authenticated;

-- Start a Suburb Streak on a map, with its first round.
create or replace function app.start_streak(p_map_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps;
begin
  perform app.uid();
  m := app.playable_map(p_map_slug);
  return app.handle_json(app.create_game(
    m.id, 'streak', '{"movement": "move", "time_limit_s": null, "rounds": 0}',
    app.deal_locations(m.id, 1, '{}', true)));
end;
$$;
revoke execute on function app.start_streak(text) from public, anon;
grant execute on function app.start_streak(text) to authenticated;

-- Make a challenge link: five rounds whatever the settings say, and at most 30 links in any 24
-- hours per player.
create or replace function app.create_challenge(p_map_slug text, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  m app.maps := app.playable_map(p_map_slug);
begin
  if not app.valid_settings(p_settings || '{"rounds": 5}') then
    perform app.fail('invalid_settings');
  end if;
  perform app.need_room();
  -- Requests at the same time count one after the other, so that together they cannot pass the limit.
  perform from app.profiles p where p.id = v_uid for no key update;
  if (
    select count(*) from app.challenges c
    where c.creator = v_uid and c.created_at > now() - interval '24 hours'
  ) >= 30 then
    perform app.fail('rate_limited');
  end if;
  return app.challenge_json(app.add_challenge(v_uid, m.id, p_settings), v_uid);
end;
$$;
revoke execute on function app.create_challenge(text, jsonb) from public, anon;
grant execute on function app.create_challenge(text, jsonb) to authenticated;

-- Check what a host chose, and return the id of the map. Rounds always have a time limit here, and
-- the map must be one that can be played now.
create or replace function app.check_lobby_choices(p_mode text, p_map_slug text, p_settings jsonb)
returns int
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select from app.mode_limits(p_mode))
    or not app.valid_settings(p_settings)
    or p_settings ->> 'time_limit_s' is null then
    perform app.fail('invalid_settings');
  end if;
  return (app.playable_map(p_map_slug)).id;
end;
$$;
revoke execute on function app.check_lobby_choices(text, text, jsonb) from public, anon;

-- Start a match with everyone in the lobby: the host only, with a number of players that suits the
-- mode, and somebody in each team. The map must still be one that can be played: its maker may have
-- taken it off the list since the host chose it.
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
  perform app.playable_map((select map.slug from app.maps map where map.id = l.map_id));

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

-- The 50 best players on a map with one movement setting, and the caller's own rank. Each player
-- counts once, with their best five-round classic game finished since the period began. Community maps
-- have no leaderboard: their makers know every place on them.
create or replace function app.leaderboard(p_map_slug text, p_movement text, p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_map_id int;
  v_since timestamptz := '-infinity';
begin
  select m.id into v_map_id from app.maps m where m.slug = p_map_slug and m.kind = 'official';
  if not found then
    perform app.fail('unknown_map');
  end if;
  if coalesce(p_movement, '') not in ('move', 'nomove', 'nmpz')
    or coalesce(p_period, '') not in ('all', 'week', 'day') then
    perform app.fail('invalid_settings');
  end if;
  if p_period <> 'all' then
    -- Midnight in Auckland, today or on Monday.
    v_since := date_trunc(p_period, now(), 'Pacific/Auckland');
  end if;

  return (
    with best as (
      select distinct on (g.player_id) g.id, g.player_id, g.total_score, g.finished_at
      from app.games g
      where g.map_id = v_map_id and g.movement = p_movement
        and g.mode = 'classic' and g.status = 'finished' and g.rounds = 5
        and g.finished_at >= v_since
      order by g.player_id, g.total_score desc, g.finished_at, g.id
    ), ranked as (
      select b.*, row_number() over (order by b.total_score desc, b.finished_at, b.id) as rank
      from best b
    )
    select jsonb_build_object(
      'entries', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'rank', r.rank,
          'player_id', r.player_id,
          'nickname', p.nickname,
          'level', app.level_for(p.xp),
          'total_score', r.total_score,
          'finished_at', r.finished_at,
          'is_me', r.player_id = v_uid
        ) order by r.rank), '[]')
        from ranked r
        join app.profiles p on p.id = r.player_id
        where r.rank <= 50
      ),
      'me', (
        select jsonb_build_object('rank', r.rank, 'total_score', r.total_score)
        from ranked r
        where r.player_id = v_uid
      )
    )
  );
end;
$$;
revoke execute on function app.leaderboard(text, text, text) from public, anon;
grant execute on function app.leaderboard(text, text, text) to authenticated;

-- Rules behind the API: finding maps ------------------------------------------------------------

-- The community maps that can be played, 24 to a page, from page 1: the most played, the most liked or
-- the newest first.
create or replace function app.browse_maps(p_sort text, p_page int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_size constant int := 24;
  v_uid uuid := app.uid();
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_skip bigint := (v_page - 1)::bigint * c_size;
begin
  if coalesce(p_sort, '') not in ('plays', 'likes', 'new') then
    perform app.fail('invalid_settings');
  end if;
  return (
    select jsonb_build_object(
      'maps', coalesce(
        jsonb_agg(app.community_map_json(listed.map, v_uid) order by listed.place)
          filter (where listed.place <= v_skip + c_size), '[]'),
      'page', v_page,
      'has_more', count(*) > c_size
    )
    from (
      select m as map, row_number() over (
        order by
          case p_sort when 'plays' then m.plays when 'likes' then m.likes end desc,
          m.published_at desc, m.id desc) as place
      from app.maps m
      where m.kind = 'community' and app.is_online(m)
    ) listed
    where listed.place > v_skip and listed.place <= v_skip + c_size + 1
  );
end;
$$;
revoke execute on function app.browse_maps(text, int) from public, anon;
grant execute on function app.browse_maps(text, int) to authenticated;

-- The caller's maps, drafts too, newest first.
create or replace function app.my_maps()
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
    select coalesce(
      jsonb_agg(app.community_map_json(m, v_uid) order by m.created_at desc, m.id desc), '[]')
    from app.maps m
    where m.owner = v_uid and m.kind = 'community' and m.removed_at is null
  );
end;
$$;
revoke execute on function app.my_maps() from public, anon;
grant execute on function app.my_maps() to authenticated;

-- A published community map, or a draft of the caller's.
create or replace function app.get_map(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  m app.maps;
begin
  select * into m
  from app.maps
  where slug = p_slug and kind = 'community' and removed_at is null
    and (published or owner = v_uid);
  if not found then
    perform app.fail('unknown_map');
  end if;
  return app.community_map_json(m, v_uid);
end;
$$;
revoke execute on function app.get_map(text) from public, anon;
grant execute on function app.get_map(text) to authenticated;

-- Like a community map, or stop liking it. Nobody can like their own.
create or replace function app.like_map(p_slug text, p_liked boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_liked boolean := coalesce(p_liked, false);
  m app.maps;
begin
  -- Likes at the same time count one after the other.
  select * into m
  from app.maps
  where slug = p_slug and kind = 'community' and removed_at is null
    and (published or owner = v_uid)
  for no key update;
  if not found then
    perform app.fail('unknown_map');
  end if;
  if m.owner = v_uid then
    perform app.fail('not_allowed');
  end if;
  if v_liked then
    insert into app.map_likes (map_id, player_id) values (m.id, v_uid) on conflict do nothing;
  else
    delete from app.map_likes where map_id = m.id and player_id = v_uid;
  end if;
  update app.maps
  set likes = (select count(*) from app.map_likes ml where ml.map_id = m.id)
  where id = m.id
  returning * into m;
  return jsonb_build_object('likes', m.likes, 'liked', v_liked);
end;
$$;
revoke execute on function app.like_map(text, boolean) from public, anon;
grant execute on function app.like_map(text, boolean) to authenticated;

-- Rules behind the API: making maps -------------------------------------------------------------

-- Make a draft with no places: at most 10 in any 24 hours per player, deleted ones included, and 20
-- maps in all. Until it is published it has the bounds of All Auckland. Names are stored as nicknames
-- are: a letter typed with a separate macron becomes the single letter.
--
-- Work on a map sets last_seen_at, here and below. It keeps the guest purge away from a maker who has
-- never finished a game.
create or replace function app.create_map(p_name text, p_description text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_name text := normalize(p_name, nfc);
  v_description text := normalize(p_description, nfc);
  m app.maps;
begin
  perform app.check_map_texts(v_name, v_description);
  perform app.need_room();
  -- Requests at the same time count one after the other, so that together they cannot pass a limit.
  update app.profiles set last_seen_at = now() where id = v_uid;
  if (
    select count(*) filter (where o.created_at > now() - interval '24 hours') >= 10
      or count(*) filter (where o.removed_at is null) >= 20
    from app.maps o
    where o.owner = v_uid
  ) then
    perform app.fail('rate_limited');
  end if;

  loop -- A slug that is taken already tries another.
    insert into app.maps (
      slug, name, description, kind, owner, south, west, north, east, scale_m, published)
    select app.random_slug(), v_name, v_description, 'community', v_uid,
           a.south, a.west, a.north, a.east, a.scale_m, false
    from app.maps a
    where a.slug = 'auckland'
    on conflict (slug) do nothing
    returning * into m;
    exit when found;
  end loop;
  return app.community_map_json(m, v_uid);
end;
$$;
revoke execute on function app.create_map(text, text) from public, anon;
grant execute on function app.create_map(text, text) to authenticated;

-- Change the name and description of a draft.
create or replace function app.update_map(p_slug text, p_name text, p_description text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps := app.own_draft(p_slug);
  v_name text := normalize(p_name, nfc);
  v_description text := normalize(p_description, nfc);
begin
  perform app.check_map_texts(v_name, v_description);
  update app.maps
  set name = v_name, description = v_description
  where id = m.id
  returning * into m;
  update app.profiles set last_seen_at = now() where id = m.owner;
  return app.community_map_json(m, app.uid());
end;
$$;
revoke execute on function app.update_map(text, text, text) from public, anon;
grant execute on function app.update_map(text, text, text) to authenticated;

-- One of the caller's maps with its places, oldest first.
create or replace function app.get_map_draft(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps := app.own_map(p_slug);
begin
  return jsonb_build_object(
    'map', app.community_map_json(m, app.uid()),
    'places', (
      select coalesce(jsonb_agg(app.place_json(l) order by l.id), '[]')
      from app.map_locations ml
      join app.locations l on l.id = ml.location_id
      where ml.map_id = m.id
    )
  );
end;
$$;
revoke execute on function app.get_map_draft(text) from public, anon;
grant execute on function app.get_map_draft(text) to authenticated;

-- Add a place to a draft: a point on the All Auckland map, at least 30 m from the map's other places,
-- with the ID of the panorama that the maker's browser found there. At most 500 places a map, and 1,000
-- new ones in any 24 hours per player. The map is locked, so places added at the same time see each
-- other.
create or replace function app.add_map_place(
  p_slug text, p_lat float8, p_lng float8, p_pano_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps := app.own_draft(p_slug);
  v_uid uuid := app.uid();
  l app.locations;
begin
  perform app.need_room();
  if not exists (
    select from app.maps a
    where a.slug = 'auckland'
      and p_lat between a.south and a.north and p_lng between a.west and a.east
  ) or coalesce(p_pano_id, '') !~ '^[!-~]{1,128}$' then
    perform app.fail('invalid_place');
  end if;
  if (select count(*) from app.map_locations ml where ml.map_id = m.id) >= 500 then
    perform app.fail('map_full');
  end if;
  if exists (
    select from app.map_locations ml
    join app.locations o on o.id = ml.location_id
    where ml.map_id = m.id and app.haversine_m(o.lat, o.lng, p_lat, p_lng) < 30
  ) then
    perform app.fail('place_too_close');
  end if;
  update app.profiles set last_seen_at = now() where id = v_uid;
  if (
    select count(*) from app.locations o
    where o.added_by = v_uid and o.checked_at > now() - interval '24 hours'
  ) >= 1000 then
    perform app.fail('rate_limited');
  end if;

  insert into app.locations (lat, lng, pano_id, suburb_id, source, status, added_by)
  values (
    p_lat, p_lng, p_pano_id, app.suburb_at(p_lat, p_lng), 'community', 'verified', v_uid)
  returning * into l;
  insert into app.map_locations (map_id, location_id) values (m.id, l.id);
  perform app.refresh_location_maps(l.id);
  return jsonb_build_object(
    'place', app.place_json(l), 'location_count', app.count_verified(m.id));
end;
$$;
revoke execute on function app.add_map_place(text, float8, float8, text) from public, anon;
grant execute on function app.add_map_place(text, float8, float8, text) to authenticated;

-- Take a place off a draft. The place itself stays for the games and challenges that hold it, until
-- app.purge_maps finds that none does. A place that is not on the map changes nothing.
create or replace function app.remove_map_place(p_slug text, p_place_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps := app.own_draft(p_slug);
begin
  delete from app.map_locations where map_id = m.id and location_id = p_place_id;
  update app.maps
  set location_count = app.count_verified(id)
  where id = m.id
  returning * into m;
  return jsonb_build_object('location_count', m.location_count);
end;
$$;
revoke execute on function app.remove_map_place(text, bigint) from public, anon;
grant execute on function app.remove_map_place(text, bigint) to authenticated;

-- Put a map on the list for everyone, which needs five verified places, or take it off again to change
-- it. Publishing sets the bounds. A map keeps the time it was first published, so that taking it off and
-- putting it back does not make it new again.
create or replace function app.publish_map(p_slug text, p_published boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps := app.own_map(p_slug);
  v_new_badge boolean := false;
begin
  if coalesce(p_published, false) and not m.published then
    if app.count_verified(m.id) < app.min_locations(m.kind) then
      perform app.fail('not_enough_places');
    end if;
    perform app.set_map_bounds(m.id);
    update app.maps
    set published = true, published_at = coalesce(published_at, now())
    where id = m.id;
    v_new_badge := app.award_badge(m.owner, 'first_map');
  elsif not coalesce(p_published, false) then
    update app.maps set published = false where id = m.id;
  end if;
  update app.profiles set last_seen_at = now() where id = m.owner;
  select * into m from app.maps where id = m.id;
  return jsonb_build_object(
    'map', app.community_map_json(m, m.owner),
    'new_badges', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug', b.slug, 'name', b.name, 'description', b.description)), '[]')
      from app.badges b
      where b.slug = 'first_map' and v_new_badge
    )
  );
end;
$$;
revoke execute on function app.publish_map(text, boolean) from public, anon;
grant execute on function app.publish_map(text, boolean) to authenticated;

-- Delete a map. It is gone for everyone at once; its row goes later, when nothing refers to it.
create or replace function app.delete_map(p_slug text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.maps := app.own_map(p_slug);
begin
  update app.maps set removed_at = now(), published = false where id = m.id;
  return true;
end;
$$;
revoke execute on function app.delete_map(text) from public, anon;
grant execute on function app.delete_map(text) to authenticated;

-- The clean-up ----------------------------------------------------------------------------------

-- Delete the community maps that nobody can reach any more, and return how many: those deleted by their
-- makers, and the drafts of makers whose accounts have gone. One that a game, challenge, party or match
-- refers to stays. Then delete the community places that are on no map and in no round or challenge. A
-- map that somebody has locked is in use, so it is left for the next time.
create or replace function app.purge_maps()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  delete from app.maps
  where id in (
    select m.id
    from app.maps m
    where m.kind = 'community'
      and (m.removed_at is not null or (m.owner is null and not m.published))
      and not exists (select from app.games g where g.map_id = m.id)
      and not exists (select from app.challenges c where c.map_id = m.id)
      and not exists (select from app.lobbies l where l.map_id = m.id)
      and not exists (select from app.matches mt where mt.map_id = m.id)
    for update skip locked
  );
  get diagnostics v_count = row_count;

  delete from app.locations l
  where l.source = 'community'
    and not exists (select from app.map_locations ml where ml.location_id = l.id)
    and not exists (select from app.game_rounds r where r.location_id = l.id)
    and not exists (select from app.match_rounds r where r.location_id = l.id)
    and not exists (
      select from (select unnest(c.location_ids) as id from app.challenges c) held
      where held.id = l.id
    );
  return v_count;
end;
$$;
revoke execute on function app.purge_maps() from public, anon;

-- Run it every day at 15:40 UTC, the small hours in Auckland, after the other clean-ups. Scheduling the
-- same name again replaces the job.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('purge-maps', '40 15 * * *', 'select app.purge_maps()');
exception when others then
  raise notice 'The map clean-up is not scheduled: %', sqlerrm;
end;
$$;

-- API -------------------------------------------------------------------------------------------

create or replace function public.browse_maps(p_sort text, p_page int)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.browse_maps(p_sort, p_page) $$;
revoke execute on function public.browse_maps(text, int) from public, anon;
grant execute on function public.browse_maps(text, int) to authenticated;

create or replace function public.my_maps()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.my_maps() $$;
revoke execute on function public.my_maps() from public, anon;
grant execute on function public.my_maps() to authenticated;

create or replace function public.get_map(p_slug text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app.get_map(p_slug) $$;
revoke execute on function public.get_map(text) from public, anon;
grant execute on function public.get_map(text) to authenticated;

create or replace function public.create_map(p_name text, p_description text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.create_map(p_name, p_description) $$;
revoke execute on function public.create_map(text, text) from public, anon;
grant execute on function public.create_map(text, text) to authenticated;

create or replace function public.update_map(p_slug text, p_name text, p_description text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.update_map(p_slug, p_name, p_description) $$;
revoke execute on function public.update_map(text, text, text) from public, anon;
grant execute on function public.update_map(text, text, text) to authenticated;

create or replace function public.get_map_draft(p_slug text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.get_map_draft(p_slug) $$;
revoke execute on function public.get_map_draft(text) from public, anon;
grant execute on function public.get_map_draft(text) to authenticated;

create or replace function public.add_map_place(
  p_slug text, p_lat float8, p_lng float8, p_pano_id text)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.add_map_place(p_slug, p_lat, p_lng, p_pano_id) $$;
revoke execute on function public.add_map_place(text, float8, float8, text) from public, anon;
grant execute on function public.add_map_place(text, float8, float8, text) to authenticated;

create or replace function public.remove_map_place(p_slug text, p_place_id bigint)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.remove_map_place(p_slug, p_place_id) $$;
revoke execute on function public.remove_map_place(text, bigint) from public, anon;
grant execute on function public.remove_map_place(text, bigint) to authenticated;

create or replace function public.publish_map(p_slug text, p_published boolean)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.publish_map(p_slug, p_published) $$;
revoke execute on function public.publish_map(text, boolean) from public, anon;
grant execute on function public.publish_map(text, boolean) to authenticated;

create or replace function public.delete_map(p_slug text)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select app.delete_map(p_slug) $$;
revoke execute on function public.delete_map(text) from public, anon;
grant execute on function public.delete_map(text) to authenticated;

create or replace function public.like_map(p_slug text, p_liked boolean)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.like_map(p_slug, p_liked) $$;
revoke execute on function public.like_map(text, boolean) from public, anon;
grant execute on function public.like_map(text, boolean) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
