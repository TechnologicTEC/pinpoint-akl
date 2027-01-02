-- Last One Standing and Suburb Survival, the clean-up of lobbies that everyone has walked away from,
-- and a guest purge that knows of live matches.
--
-- Both modes drop players until one is left, who wins. Last One Standing drops the lowest scorer of
-- each round. In Suburb Survival everyone has three lives, and a pin in the wrong suburb costs one.
--
-- The functions that differ by mode are replaced here once more, with the rules of the earlier modes
-- as they were.

-- Rules -----------------------------------------------------------------------------------------

-- How the guesses of a round compare in the two elimination modes: 1 is the best. Any guess beats no
-- guess. Last One Standing goes by the score and Suburb Survival by the distance; then the earlier
-- guess is better, and among players without one the higher running total, then the earlier joiner.
-- A player's total no longer changes once they are out, so a past round compares as it did then.
create or replace function app.round_standings(m app.matches, p_round_no int)
returns table (player_id uuid, standing bigint)
language sql
stable
set search_path = ''
as $$
  select g.player_id, row_number() over (
    order by
      g.guessed_at is null,
      case m.mode when 'survival' then g.distance_m else -g.score end,
      g.guessed_at,
      mp.total_score desc,
      mp.joined_at,
      mp.player_id)
  from app.match_guesses g
  join app.match_players mp on mp.match_id = g.match_id and mp.player_id = g.player_id
  where g.match_id = m.id and g.round_no = p_round_no;
$$;
revoke execute on function app.round_standings(app.matches, int) from public, anon;

-- Take these players out of the match in this round.
create or replace function app.eliminate(m app.matches, p_round_no int, p_players uuid[])
returns void
language sql
set search_path = ''
as $$
  update app.match_players
  set eliminated_round = p_round_no
  where match_id = m.id and player_id = any (p_players);
  update app.match_guesses
  set eliminated = true
  where match_id = m.id and round_no = p_round_no and player_id = any (p_players);
$$;
revoke execute on function app.eliminate(app.matches, int, uuid[]) from public, anon;

-- Eliminate the lowest scorer of the round, or the lowest two while more than six players are in.
create or replace function app.resolve_last_standing(m app.matches, p_round_no int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_in uuid[] := array(select app.still_in(m));
begin
  perform app.eliminate(m, p_round_no, array(
    select s.player_id
    from app.round_standings(m, p_round_no) s
    where s.player_id = any (v_in)
    order by s.standing desc
    limit case when cardinality(v_in) > 6 then 2 else 1 end
  ));
end;
$$;
revoke execute on function app.resolve_last_standing(app.matches, int) from public, anon;

-- Take a life for a pin outside the location's suburb or no pin, and from round 6 one more from the
-- farthest pin; everyone without a pin is farthest then. Players with no lives left are eliminated. If
-- that is everyone, the one with the closest pin stays in on one life. Each guess records the lives that
-- really went: nobody loses more than they had, and the one spared keeps the last.
create or replace function app.resolve_survival(m app.matches, p_round_no int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_in uuid[] := array(select app.still_in(m));
begin
  -- A player who guessed and then left has a guess to mark too, but no lives to lose. Until the end of
  -- this function lives_lost holds the lives before the round.
  update app.match_guesses g
  set suburb_id = pin.suburb_id,
      correct = coalesce(pin.suburb_id = pin.actual_id, false),
      lives_lost = pin.lives
  from (
    select pg.player_id, mp.lives, app.suburb_at(pg.lat, pg.lng) as suburb_id,
           l.suburb_id as actual_id
    from app.match_guesses pg
    join app.match_players mp on mp.match_id = pg.match_id and mp.player_id = pg.player_id
    join app.match_rounds r on r.match_id = pg.match_id and r.round_no = pg.round_no
    join app.locations l on l.id = r.location_id
    where pg.match_id = m.id and pg.round_no = p_round_no
  ) pin
  where g.match_id = m.id and g.round_no = p_round_no and g.player_id = pin.player_id;

  with cost as (
    select g.player_id,
           (not g.correct)::int
             + (p_round_no >= 6 and rank() over (order by g.distance_m desc nulls first) = 1)::int
             as lives
    from app.match_guesses g
    where g.match_id = m.id and g.round_no = p_round_no and g.player_id = any (v_in)
  )
  update app.match_players mp
  set lives = greatest(0, mp.lives - cost.lives)
  from cost
  where mp.match_id = m.id and mp.player_id = cost.player_id;

  if not exists (
    select from app.match_players mp
    where mp.match_id = m.id and mp.player_id = any (v_in) and mp.lives > 0
  ) then
    update app.match_players
    set lives = 1
    where match_id = m.id and player_id = (
      select s.player_id
      from app.round_standings(m, p_round_no) s
      where s.player_id = any (v_in)
      order by s.standing
      limit 1
    );
  end if;
  update app.match_guesses g
  set lives_lost = g.lives_lost - mp.lives
  from app.match_players mp
  where g.match_id = m.id and g.round_no = p_round_no
    and mp.match_id = g.match_id and mp.player_id = g.player_id;
  perform app.eliminate(m, p_round_no, array(
    select mp.player_id
    from app.match_players mp
    where mp.match_id = m.id and mp.player_id = any (v_in) and mp.lives = 0
  ));
end;
$$;
revoke execute on function app.resolve_survival(app.matches, int) from public, anon;

-- The rules of each mode ------------------------------------------------------------------------

-- Before the first round: give the players their starting health or lives.
create or replace function app.mode_setup(m app.matches)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case m.mode
    when 'classic' then null;
    when 'duel', 'team_duel' then
      update app.match_players set health = 6000 where match_id = m.id;
    when 'last_standing' then null;
    when 'survival' then
      update app.match_players set lives = 3 where match_id = m.id;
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
    -- The first guess leaves the others 15 s, or 20 s in a Team Duel, unless less is left anyway.
    when 'duel', 'team_duel' then
      update app.match_rounds
      set deadline = least(
        deadline,
        first_guess_at + make_interval(secs => case m.mode when 'duel' then 15 else 20 end))
      where match_id = m.id and round_no = p_round_no;
    when 'last_standing', 'survival' then null;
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
    when 'duel', 'team_duel' then perform app.resolve_duel(m, p_round_no);
    when 'last_standing' then perform app.resolve_last_standing(m, p_round_no);
    when 'survival' then perform app.resolve_survival(m, p_round_no);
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
    when 'duel', 'team_duel' then
      return m.round_no >= 30 or exists (
        select from app.match_players mp where mp.match_id = m.id and mp.health = 0
      );
    when 'last_standing', 'survival' then return false; -- only when one player is left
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
    -- The side with the most health; members of a team share a place. Those who left come after the
    -- rest, so a side with nobody left loses whatever its health. On equal health both sides win, and
    -- there is no winning team.
    when 'duel', 'team_duel' then
      update app.match_players mp
      set place = ranked.place
      from (
        select player_id, dense_rank() over (
          order by left_at is not null, health desc) as place
        from app.match_players
        where match_id = m.id
      ) ranked
      where mp.match_id = m.id and mp.player_id = ranked.player_id;
      update app.matches
      set winning_team = (
        select min(mp.team)
        from app.match_players mp
        where mp.match_id = m.id and mp.place = 1
        having count(distinct mp.team) = 1
      )
      where id = m.id;
    -- The player still in, then the others from the last one out to the first. Players eliminated in
    -- one round are placed by how they did in it; one who left during that round was out before them.
    -- More than one player is still in only when the map has run out of locations: the most lives win
    -- then, and after that the highest total and the smallest total distance.
    when 'last_standing', 'survival' then
      update app.match_players mp
      set place = ranked.place
      from (
        select p.player_id, rank() over (
          order by
            case when g.eliminated then r.resolved_at else p.left_at end desc nulls first,
            g.eliminated desc nulls last,
            s.standing,
            p.lives desc, p.total_score desc, p.total_distance_m) as place
        from app.match_players p
        left join app.match_rounds r on r.match_id = m.id and r.round_no = p.eliminated_round
        left join app.match_guesses g
          on g.match_id = m.id and g.round_no = p.eliminated_round and g.player_id = p.player_id
        left join lateral app.round_standings(m, p.eliminated_round) s on s.player_id = p.player_id
        where p.match_id = m.id
      ) ranked
      where mp.match_id = m.id and mp.player_id = ranked.player_id;
  end case;
end;
$$;
revoke execute on function app.mode_rank(app.matches) from public, anon;

-- Leaving ---------------------------------------------------------------------------------------

-- Take a player who leaves a lobby out of its running match, if they play in it. The others no longer
-- wait for them; a last side left wins at once. In Last One Standing, leaving is being eliminated. Once
-- the match is settled, leaving changes nothing in it. The caller holds the lobby's lock.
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
  set left_at = now(),
      eliminated_round = case
        when m.mode = 'last_standing' then coalesce(eliminated_round, m.round_no)
        else eliminated_round
      end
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

-- The lobby clean-up ----------------------------------------------------------------------------

-- Delete the lobbies in which nothing has happened for 24 hours, with their members and matches, and
-- return how many. A lobby that somebody has locked is in use, so it is left for the next time.
create or replace function app.purge_old_lobbies()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  delete from app.lobbies
  where id in (
    select l.id
    from app.lobbies l
    where l.updated_at < now() - interval '24 hours'
    for update skip locked
  );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function app.purge_old_lobbies() from public, anon;

-- Run the clean-up every hour, at half past, away from the guest purge on the hour. Scheduling the
-- same name again replaces the job.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('purge-old-lobbies', '30 * * * *', 'select app.purge_old_lobbies()');
exception when others then
  raise notice 'The lobby clean-up is not scheduled: %', sqlerrm;
end;
$$;

-- The guest purge -------------------------------------------------------------------------------

-- Delete the guests who have been idle for 90 days and never finished a game, and return how many.
-- Idle means no game finished, none started and no live match played in that time. Whoever has XP has
-- finished a game or a match, and whoever is in a lobby is still here. Admins are never deleted.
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
    and p.xp = 0
    and p.last_seen_at < now() - interval '90 days'
    and not exists (
      select from app.games g
      where g.player_id = p.id
        and (g.status = 'finished' or g.created_at > now() - interval '90 days')
    )
    and not exists (select from app.lobby_players lp where lp.player_id = p.id)
    and not exists (
      select from app.match_players mp
      join app.matches m on m.id = mp.match_id
      where mp.player_id = p.id and m.started_at > now() - interval '90 days'
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function app.purge_idle_guests() from public, anon;
