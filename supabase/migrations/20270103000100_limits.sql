-- Limits that keep the free database from filling up: how many games a player can start in a day, a
-- stop to new data once the database is nearly full, and the daily clean-up of abandoned solo games.

-- Room in the database --------------------------------------------------------------------------

-- How large the database was when it was last measured: one row.
create table app.site_state (
  id         boolean primary key default true check (id),
  db_bytes   bigint not null default 0,
  checked_at timestamptz not null default now()
);
insert into app.site_state default values;

alter table app.site_state enable row level security;
revoke all on app.site_state from public, anon, authenticated;

-- Measure the database.
create or replace function app.check_room()
returns void
language sql
security definer
set search_path = ''
as $$
  update app.site_state set db_bytes = pg_database_size(current_database()), checked_at = now();
$$;
revoke execute on function app.check_room() from public, anon;

-- Fail when the database is nearly full. Everything that starts something new calls this first; what
-- is under way goes on. The free plan allows 500 MB, so this leaves room for that and for an hour's
-- growth between two measurements.
create or replace function app.need_room()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select from app.site_state s where s.db_bytes > 420 * 1024 * 1024) then
    perform app.fail('server_full');
  end if;
end;
$$;
revoke execute on function app.need_room() from public, anon;

-- Starting games and challenges -----------------------------------------------------------------

-- Start a game for the caller, with one round per location and a random heading for each. At most 300
-- games in any 24 hours per player, in every solo mode together. The settings must already be checked.
-- Casting by way of numeric accepts a whole number sent as 60.0.
create or replace function app.create_game(
  p_map_id int, p_mode text, p_settings jsonb, p_location_ids bigint[],
  p_challenge_id bigint default null)
returns app.games
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  g app.games;
begin
  perform app.need_room();
  -- Starts at the same time count one after the other, so that together they cannot pass the limit.
  perform from app.profiles p where p.id = v_uid for no key update;
  if (
    select count(*) from app.games o
    where o.player_id = v_uid and o.created_at > now() - interval '24 hours'
  ) >= 300 then
    perform app.fail('rate_limited');
  end if;

  insert into app.games (player_id, map_id, mode, movement, time_limit_s, rounds, challenge_id)
  values (
    v_uid, p_map_id, p_mode, p_settings ->> 'movement',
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
  v_map_id int;
begin
  select m.id into v_map_id from app.maps m where m.slug = p_map_slug;
  if not found then
    perform app.fail('unknown_map');
  end if;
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
  return app.challenge_json(app.add_challenge(v_uid, v_map_id, p_settings), v_uid);
end;
$$;
revoke execute on function app.create_challenge(text, jsonb) from public, anon;
grant execute on function app.create_challenge(text, jsonb) to authenticated;

-- The clean-up ----------------------------------------------------------------------------------

-- Delete the classic and streak games that were started over 30 days ago and never finished, with
-- their rounds, and return how many. Unfinished daily and challenge games stay: without them their
-- players could start the same challenge again, knowing its answers.
create or replace function app.purge_old_games()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  delete from app.games
  where status = 'active'
    and mode in ('classic', 'streak')
    and created_at < now() - interval '30 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function app.purge_old_games() from public, anon;

-- Measure the database every hour at 45 minutes past, and clear old games every day at 15:20 UTC, the
-- small hours in Auckland: both away from the other clean-ups. Scheduling the same name again
-- replaces the job.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('check-room', '45 * * * *', 'select app.check_room()');
  perform cron.schedule('purge-old-games', '20 15 * * *', 'select app.purge_old_games()');
exception when others then
  raise notice 'The database check and the game clean-up are not scheduled: %', sqlerrm;
end;
$$;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
