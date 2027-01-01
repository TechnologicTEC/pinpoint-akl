-- Duel and Team Duel: two sides with 6,000 health each. The lower-scoring side of a round loses
-- health, and a side at 0 has lost.
--
-- A side is one player in a Duel and a team in a Team Duel. Health is kept on every player in both:
-- a team's members, also those who left, always have the same, so one rule serves both modes.
--
-- The functions from the matches migration that differ by mode are replaced here, with the rules of
-- the earlier modes as they were.

-- Rules -----------------------------------------------------------------------------------------

-- How many times the score gap a round of a duel costs: once in rounds 1 to 4, one and a half times
-- in round 5, and half as much more each round after that.
create or replace function app.duel_multiplier(p_round_no int)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select greatest(1, 1 + 0.5 * (p_round_no - 4));
$$;
revoke execute on function app.duel_multiplier(int) from public, anon;

-- Take the damage of a duel's round from the side that scored less. A side scores its best guess,
-- which still counts when the player who made it has left.
create or replace function app.resolve_duel(m app.matches, p_round_no int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_team int; -- the lower side: a team, or else a player
  v_player uuid;
  v_gap int;
  v_damage int;
begin
  select side.team, side.player_id, max(side.score) over () - side.score
  into v_team, v_player, v_gap
  from (
    select mp.team, case when mp.team is null then mp.player_id end as player_id,
           max(g.score) as score
    from app.match_guesses g
    join app.match_players mp on mp.match_id = g.match_id and mp.player_id = g.player_id
    where g.match_id = m.id and g.round_no = p_round_no
    group by 1, 2
  ) side
  order by side.score
  limit 1;
  select round(v_gap * r.multiplier) into v_damage
  from app.match_rounds r
  where r.match_id = m.id and r.round_no = p_round_no;

  update app.match_guesses set damage = 0 where match_id = m.id and round_no = p_round_no;
  if v_damage = 0 then
    return;
  end if;
  update app.match_guesses g
  set damage = v_damage
  from app.match_players mp
  where g.match_id = m.id and g.round_no = p_round_no
    and mp.match_id = m.id and mp.player_id = g.player_id
    and (mp.team = v_team or mp.player_id = v_player);
  update app.match_players mp
  set health = greatest(0, mp.health - v_damage)
  where mp.match_id = m.id and (mp.team = v_team or mp.player_id = v_player);
  update app.match_rounds
  set damage = jsonb_build_object('to_player', v_player, 'to_team', v_team, 'amount', v_damage)
  where match_id = m.id and round_no = p_round_no;
end;
$$;
revoke execute on function app.resolve_duel(app.matches, int) from public, anon;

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
  end case;
end;
$$;
revoke execute on function app.mode_rank(app.matches) from public, anon;

-- The engine ------------------------------------------------------------------------------------

-- Start the next round of a match at this location, with the multiplier of the round in the duels.
create or replace function app.start_round(m app.matches, p_location_id bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into app.match_rounds (
    match_id, round_no, location_id, heading, started_at, deadline, multiplier)
  values (
    m.id, m.round_no + 1, p_location_id, floor(random() * 360)::int, now(), app.round_deadline(m),
    case when m.mode in ('duel', 'team_duel') then app.duel_multiplier(m.round_no + 1) else 1 end);
  update app.matches
  set round_no = m.round_no + 1, phase = 'guessing', phase_ends_at = null
  where id = m.id;
end;
$$;
revoke execute on function app.start_round(app.matches, bigint) from public, anon;
