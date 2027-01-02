-- Ranked duels: a queue that pairs players by rating, the rating change when their match is settled,
-- and the season board.
--
-- A ranked match is an ordinary Duel in a lobby of two that the queue makes, so everything that runs a
-- party's match runs it too. Such a lobby is for one match: nobody else can join it, and it never opens
-- again. Its players leave it by looking for the next match.
--
-- Nothing runs on a timer. A waiting player's page asks for their status every 3 s, and each time the
-- server pairs them if it can. A player who stops asking is dropped.
--
-- Lock order: the queue, then moves between lobbies, lobby, match, game, map, profiles by id.

-- Tables ----------------------------------------------------------------------------------------

alter table app.lobbies
  add column ranked boolean not null default false; -- made by the queue, for one match
alter table app.matches
  add column ranked boolean not null default false,
  add column voided boolean not null default false; -- a player reported Street View down
alter table app.match_players
  add column rating_before int, -- ranked only, as is the next
  add column rating_after int; -- null until settled

-- Who is waiting for a ranked match. Only a player who is in no lobby waits.
create table app.ranked_queue (
  player_id uuid primary key references app.profiles (id) on delete cascade,
  rating    int not null,
  queued_at timestamptz not null,
  seen_at   timestamptz not null -- when they last asked for their status
);

-- What each ranked match did to each of its two players. The match is deleted after a day and this
-- stays, so its id is not a foreign key, and nor is the opponent's.
create table app.rating_history (
  id            bigint generated always as identity primary key,
  player_id     uuid not null references app.profiles (id) on delete cascade,
  match_id      uuid not null,
  opponent_id   uuid not null,
  result        text not null check (result in ('win', 'loss', 'draw', 'void')), -- void: not rated
  rating_before int not null,
  rating_after  int not null,
  reported_down boolean not null default false, -- this player said that Street View was down
  played_at     timestamptz not null default now()
);
create index rating_history_player_idx on app.rating_history (player_id, played_at desc);
create index rating_history_played_idx on app.rating_history (played_at);

alter table app.ranked_queue enable row level security;
alter table app.rating_history enable row level security;

revoke all on app.ranked_queue, app.rating_history from public, anon, authenticated;

-- Ratings ---------------------------------------------------------------------------------------

create or replace function app.division_for(p_rating int)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_rating >= 1500 then 'diamond'
    when p_rating >= 1300 then 'platinum'
    when p_rating >= 1100 then 'gold'
    when p_rating >= 900 then 'silver'
    else 'bronze'
  end;
$$;
revoke execute on function app.division_for(int) from public, anon;

-- How many points a match moves a rating by: Elo with K = 32. p_result is 1 for a win, 0.5 for a draw
-- and 0 for a loss.
create or replace function app.elo_change(p_mine int, p_theirs int, p_result numeric)
returns int
language sql
immutable
set search_path = ''
as $$
  select round(32 * (p_result - 1 / (1 + power(10::numeric, (p_theirs - p_mine) / 400.0))))::int;
$$;
revoke execute on function app.elo_change(int, int, numeric) from public, anon;

-- When the season began: a season is a calendar month in Auckland.
create or replace function app.season_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now(), 'Pacific/Auckland');
$$;
revoke execute on function app.season_start() from public, anon;

-- Rate the two players of a ranked match that is being settled, and note it in their history. Unless it
-- is finished it is void and moves no rating. The change is worked out for the first player and negated
-- for the second, so that they always match; only the floor of 100 can make them differ.
create or replace function app.rate_match(m app.matches, p_status text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_first app.match_players;
  v_second app.match_players;
  v_change int := 0;
begin
  select * into v_first
  from app.match_players where match_id = m.id order by joined_at, player_id limit 1;
  select * into v_second
  from app.match_players where match_id = m.id order by joined_at, player_id offset 1 limit 1;
  if p_status = 'finished' then
    v_change := app.elo_change(v_first.rating_before, v_second.rating_before, case
      when v_first.place < v_second.place then 1
      when v_first.place = v_second.place then 0.5
      else 0
    end);
  end if;
  update app.match_players
  set rating_after = greatest(
    100, rating_before + case when player_id = v_first.player_id then v_change else -v_change end)
  where match_id = m.id;

  perform from app.profiles p
  where p.id in (v_first.player_id, v_second.player_id)
  order by p.id
  for no key update;
  -- A player whose account is being deleted leaves the match in a trigger on their own profile, which
  -- may not be updated there.
  update app.profiles p
  set rating = mp.rating_after
  from app.match_players mp
  where mp.match_id = m.id and mp.player_id = p.id and mp.rating_after <> mp.rating_before
    and not (mp.left_at is not null and pg_trigger_depth() > 0);

  insert into app.rating_history (
    player_id, match_id, opponent_id, result, rating_before, rating_after)
  select mine.player_id, m.id, theirs.player_id,
         case
           when p_status <> 'finished' then 'void'
           when mine.place < theirs.place then 'win'
           when mine.place = theirs.place then 'draw'
           else 'loss'
         end,
         mine.rating_before, mine.rating_after
  from app.match_players mine
  join app.match_players theirs
    on theirs.match_id = mine.match_id and theirs.player_id <> mine.player_id
  where mine.match_id = m.id;
end;
$$;
revoke execute on function app.rate_match(app.matches, text) from public, anon;

-- Settling a match ------------------------------------------------------------------------------

-- Settle a match as 'finished' or 'abandoned', once. A finished one ranks its players and gives 100 XP
-- to each who did not leave, eliminated or not, and 100 more and the first_win badge to the winners.
-- Nothing that players do afterwards changes that. On a community map those who did not leave also
-- count towards its plays.
--
-- A match in which nobody has made a guess pays nothing, and is abandoned: nobody has won it. A ranked
-- match that a player has left is the exception. It is lost and won whether or not anybody had guessed;
-- a player could otherwise pick their opponents by leaving at once.
create or replace function app.settle_match(m app.matches, p_status text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_played boolean := exists (
    select from app.match_rounds r where r.match_id = m.id and r.first_guess_at is not null
  );
  v_walkover boolean := m.ranked and exists (
    select from app.match_players mp where mp.match_id = m.id and mp.left_at is not null
  );
  v_status text := case when v_played or v_walkover then p_status else 'abandoned' end;
begin
  if v_status = 'finished' then
    perform app.mode_rank(m);
  end if;
  update app.match_players
  set xp_awarded = case
    when v_status <> 'finished' or not v_played or left_at is not null then 0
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
  end if;
  if m.ranked then
    perform app.rate_match(m, v_status);
  end if;
  if v_status = 'finished' and v_played then
    -- When one statement deletes both players of a ranked match, the one who has not left yet has no
    -- account any more. This would be the second change to their profile, which checks for it again.
    update app.profiles p
    set xp = p.xp + mp.xp_awarded, last_seen_at = now()
    from app.match_players mp
    where mp.match_id = m.id and mp.player_id = p.id and mp.left_at is null
      and exists (select from auth.users u where u.id = p.id);
    perform app.award_badge(mp.player_id, 'first_win')
    from app.match_players mp
    where mp.match_id = m.id and mp.left_at is null and mp.place = 1;
  end if;
  update app.matches set status = v_status, finished_at = now() where id = m.id;
end;
$$;
revoke execute on function app.settle_match(app.matches, text) from public, anon;

-- JSON shapes -----------------------------------------------------------------------------------

-- A profile as `viewer` may see it, or null when there is none with that id. Now with the player's
-- rating and division.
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

-- A match as the caller may see it. While a round is guessed this gives its panorama but never the
-- position, and says who has guessed but not where; only the caller's own pin is shown. The places, the
-- winners, the XP and the new ratings come with the final standings: in the results of the last round
-- only the status tells that it was the last.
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
    ) end,
    'ranked', case when m.ranked then jsonb_build_object(
      'voided', m.voided,
      'players', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'player_id', mp.player_id,
          'rating', shown.rating,
          'division', app.division_for(shown.rating),
          'change', case when m.phase = 'over' then mp.rating_after - mp.rating_before end
        ) order by mp.joined_at, mp.player_id), '[]')
        from app.match_players mp
        cross join lateral (
          select case when m.phase = 'over' then mp.rating_after else mp.rating_before end as rating
        ) shown
        where mp.match_id = m.id
      )
    ) end
  )
  from app.match_rounds r
  join app.locations l on l.id = r.location_id
  where r.match_id = m.id and r.round_no = m.round_no;
$$;
revoke execute on function app.match_json(app.matches) from public, anon;

-- A lobby, its members, longest-present first, and the match being played or just over, as the caller
-- may see them. server_now is the clock's time and not the request's, which is stale by as long as the
-- request waited for a lock; a page sets its countdown by it.
create or replace function app.state_json(p_lobby_id uuid)
returns jsonb
language sql
volatile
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
      'host_away', app.host_away(l),
      'ranked', l.ranked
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
    'server_now', clock_timestamp()
  )
  from app.lobbies l
  where l.id = p_lobby_id;
$$;
revoke execute on function app.state_json(uuid) from public, anon;

-- How long a player who joined the queue then has waited, in whole seconds.
create or replace function app.waited_s(p_queued_at timestamptz)
returns int
language sql
volatile
set search_path = ''
as $$
  select floor(extract(epoch from clock_timestamp() - p_queued_at))::int;
$$;
revoke execute on function app.waited_s(timestamptz) from public, anon;

-- How far apart two ratings may be when the longer wait of the two is this many seconds. Null: any gap.
create or replace function app.ranked_gap(p_waited_s int)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when p_waited_s < 60 then 100 + 20 * p_waited_s end;
$$;
revoke execute on function app.ranked_gap(int) from public, anon;

-- Where a player stands with the queue. They are matched until the final standings of their match show.
create or replace function app.ranked_status_json(p_player uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select jsonb_build_object(
    'status', case
      when matched.code is not null then 'matched'
      when q.player_id is not null then 'waiting'
      else 'idle'
    end,
    'rating', p.rating,
    'division', app.division_for(p.rating),
    'played', (
      select count(*)
      from app.rating_history h
      where h.player_id = p.id and h.result <> 'void' and h.played_at >= app.season_start()
    ),
    'waited_s', waited.seconds,
    'gap', app.ranked_gap(waited.seconds),
    'code', matched.code,
    'server_now', clock_timestamp()
  )
  from app.profiles p
  left join app.ranked_queue q on q.player_id = p.id
  cross join lateral (select app.waited_s(q.queued_at) as seconds) waited
  left join lateral (
    select l.code
    from app.lobby_players lp
    join app.lobbies l on l.id = lp.lobby_id
    join app.matches m on m.id = l.match_id
    where lp.player_id = p.id and l.ranked and m.phase <> 'over'
  ) matched on true
  where p.id = p_player;
$$;
revoke execute on function app.ranked_status_json(uuid) from public, anon;

-- Broadcasts ------------------------------------------------------------------------------------

-- Whether the caller may use a Realtime topic: the one of the lobby they are in, and their own.
create or replace function app.can_use_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_topic = 'player:' || auth.uid(), false) or exists (
    select from app.lobby_players lp
    where lp.player_id = auth.uid() and p_topic = 'lobby:' || lp.lobby_id
  );
$$;
revoke execute on function app.can_use_topic(text) from public, anon;
grant execute on function app.can_use_topic(text) to authenticated;

-- Tell a player's open pages to look again, at what the event names. It carries nothing else.
create or replace function app.tell_player(p_player uuid, p_event text)
returns void
language sql
security definer
set search_path = ''
as $$
  select realtime.send('{}'::jsonb, p_event, 'player:' || p_player, true);
$$;
revoke execute on function app.tell_player(uuid, text) from public, anon;

-- Lobbies and matches ---------------------------------------------------------------------------

-- Put a player in a lobby, and take them off the ranked queue. In a team_duel lobby they join the
-- smaller team, or team 1 when the teams are equal. The caller holds the lobby's lock and the player's
-- lock_moves.
create or replace function app.add_member(p_lobby_id uuid, p_player uuid)
returns void
language sql
set search_path = ''
as $$
  delete from app.ranked_queue where player_id = p_player;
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

-- Join the lobby with this code, and leave any other. For a member it only returns the state, which
-- is how a reloaded page finds its way back. Joining while a match runs is allowed. To anybody else a
-- ranked lobby does not exist.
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
  if not exists (
    select from app.lobbies l where l.id = v_lobby_id and l.status <> 'closed' and not l.ranked
  ) then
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

-- Start a match with everyone in this lobby, whose lock the caller holds and whose players suit its
-- mode: at most 100 matches a lobby. The map must still be one that can be played: its maker may have
-- taken it off the list since it was chosen.
create or replace function app.begin_match(l app.lobbies)
returns void
language plpgsql
set search_path = ''
as $$
declare
  m app.matches;
begin
  perform app.playable_map((select map.slug from app.maps map where map.id = l.map_id));
  perform app.need_room();
  if (select count(*) from app.matches o where o.lobby_id = l.id) >= 100 then
    perform app.fail('rate_limited');
  end if;

  insert into app.matches (lobby_id, mode, map_id, movement, time_limit_s, rounds, ranked)
  values (l.id, l.mode, l.map_id, l.movement, l.time_limit_s, l.rounds, l.ranked)
  returning * into m;
  insert into app.match_players (match_id, player_id, team, joined_at, rating_before)
  select m.id, lp.player_id, lp.team, lp.joined_at, case when l.ranked then p.rating end
  from app.lobby_players lp
  join app.profiles p on p.id = lp.player_id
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
end;
$$;
revoke execute on function app.begin_match(app.lobbies) from public, anon;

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

  perform app.begin_match(l);
  return app.state_json(l.id);
end;
$$;
revoke execute on function app.start_match(uuid) from public, anon;
grant execute on function app.start_match(uuid) to authenticated;

-- Guess the round being played. The last guess awaited resolves it. In the first second after a bad
-- location restarted the round, a guess is about the old one: nobody can have seen the new street yet.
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
  if r.swaps > 0 and now() < r.started_at + interval '1 second' then
    perform app.fail('round_over');
  end if;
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

-- Go back to the lobby once the match is over, with nobody ready: the host only, and never in a ranked
-- lobby. In a lobby that is already open this changes nothing.
create or replace function app.rematch(p_lobby_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l app.lobbies := app.member_lobby(p_lobby_id);
begin
  if l.ranked then
    perform app.fail('not_allowed');
  end if;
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

-- The queue -------------------------------------------------------------------------------------

-- Hold the ranked queue until the transaction ends. Every function that pairs players, or needs to know
-- that nobody is pairing them, takes this lock before any other.
create or replace function app.lock_ranked_queue()
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('ranked queue', 0));
$$;
revoke execute on function app.lock_ranked_queue() from public, anon;

-- Drop the players whose page has not asked for 15 s. A row that is locked belongs to a player who is
-- joining a party, which takes them off the queue anyway.
create or replace function app.drop_silent_players()
returns void
language sql
set search_path = ''
as $$
  delete from app.ranked_queue
  where player_id in (
    select q.player_id
    from app.ranked_queue q
    where q.seen_at <= clock_timestamp() - interval '15 seconds'
    for update skip locked
  );
$$;
revoke execute on function app.drop_silent_players() from public, anon;

-- Start a ranked match for a waiting player if somebody suits them: the closest rating within the gap,
-- then the longest wait, and not one they have met five times in the last 24 hours. The caller holds
-- the queue's lock and the player's lock_moves.
--
-- It does not wait for the rival's lock_moves. Whoever holds that is joining a party, and so about to
-- leave the queue; and they may be waiting for the very lobby that the caller has just left.
create or replace function app.pair_ranked(p_player uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rival uuid;
  l app.lobbies;
begin
  select other.player_id into v_rival
  from app.ranked_queue mine
  join app.ranked_queue other on other.player_id <> mine.player_id
  cross join lateral (
    select abs(other.rating - mine.rating) as gap,
           app.ranked_gap(app.waited_s(least(mine.queued_at, other.queued_at))) as allowed
  ) apart
  where mine.player_id = p_player
    and (apart.allowed is null or apart.gap <= apart.allowed)
    and (
      select count(*)
      from app.rating_history h
      where h.player_id = p_player and h.opponent_id = other.player_id
        and h.played_at > now() - interval '24 hours'
    ) < 5
  order by apart.gap, other.queued_at, other.player_id
  limit 1;
  if v_rival is null
    or not pg_try_advisory_xact_lock(hashtextextended('lobby move ' || v_rival, 0)) then
    return;
  end if;
  perform from app.profiles p
  where p.id in (p_player, v_rival)
  order by p.id
  for no key update;
  -- The rival may have gone to a party since they were picked.
  if (select count(*) from app.ranked_queue q where q.player_id in (p_player, v_rival)) < 2 then
    return;
  end if;

  -- Nobody made this lobby, so it counts towards nobody's daily limit. Version 0 becomes 1 with the
  -- first broadcast. A Duel does not use the number of rounds.
  loop
    insert into app.lobbies (
      code, host_id, created_by, mode, map_id, movement, time_limit_s, rounds, status, version, ranked)
    select app.random_code(), v_rival, '00000000-0000-0000-0000-000000000000', 'duel', m.id, 'move',
           60, 5, 'in_match', 0, true
    from app.maps m
    where m.slug = 'auckland'
    on conflict (code) do nothing
    returning * into l;
    exit when found;
  end loop;
  perform app.add_member(l.id, v_rival); -- off the queue, too
  perform app.add_member(l.id, p_player);
  perform app.begin_match(l);
  perform app.tell_player(v_rival, 'ranked');
end;
$$;
revoke execute on function app.pair_ranked(uuid) from public, anon;

-- Rules behind the API --------------------------------------------------------------------------

-- Look for a ranked match, and leave any party for it. For a player who is waiting already it is the
-- same as ranked_status. It does not take a player out of a match that is going on.
create or replace function app.ranked_enqueue()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
  v_old uuid;
  l app.lobbies;
begin
  perform app.lock_ranked_queue();
  v_old := app.lock_moves(v_uid);
  select * into l from app.lobbies where id = v_old for update;
  if exists (select from app.matches m where m.id = l.match_id and m.phase <> 'over') then
    if not l.ranked then
      perform app.fail('match_running');
    end if;
    return app.ranked_status_json(v_uid);
  end if;
  -- Say so now rather than when somebody is found.
  perform app.playable_map('auckland');
  perform app.need_room();

  perform app.remove_member(v_old, v_uid);
  perform app.drop_silent_players();
  insert into app.ranked_queue (player_id, rating, queued_at, seen_at)
  select p.id, p.rating, clock_timestamp(), clock_timestamp()
  from app.profiles p
  where p.id = v_uid
  on conflict (player_id) do update set seen_at = excluded.seen_at;
  perform app.pair_ranked(v_uid);
  return app.ranked_status_json(v_uid);
end;
$$;
revoke execute on function app.ranked_enqueue() from public, anon;
grant execute on function app.ranked_enqueue() to authenticated;

-- Where the caller stands with the queue. A waiting player's page asks every 3 s, which keeps them on
-- the queue and is when they are paired.
create or replace function app.ranked_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
begin
  perform app.lock_ranked_queue();
  perform app.lock_moves(v_uid);
  perform app.drop_silent_players();
  update app.ranked_queue set seen_at = clock_timestamp() where player_id = v_uid;
  if found then
    perform app.pair_ranked(v_uid);
  end if;
  return app.ranked_status_json(v_uid);
end;
$$;
revoke execute on function app.ranked_status() from public, anon;
grant execute on function app.ranked_status() to authenticated;

-- Stop looking. A player who has been paired by now stays matched.
create or replace function app.ranked_cancel()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := app.uid();
begin
  perform app.lock_ranked_queue();
  delete from app.ranked_queue where player_id = v_uid;
  return app.ranked_status_json(v_uid);
end;
$$;
revoke execute on function app.ranked_cancel() from public, anon;
grant execute on function app.ranked_cancel() to authenticated;

-- The 50 highest ratings among the players with a rated match this season, and the caller's own place.
-- It shows ratings as they are now, with this season's matches and wins.
create or replace function app.ranked_board()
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
    with season as (
      select h.player_id, count(*) as played, count(*) filter (where h.result = 'win') as won
      from app.rating_history h
      where h.played_at >= app.season_start() and h.result <> 'void'
      group by h.player_id
    ), ranked as (
      select p.id, row_number() over (order by p.rating desc, s.won desc, p.id) as rank,
             p.nickname, p.rating, s.played, s.won
      from season s
      join app.profiles p on p.id = s.player_id
    ), listed as (
      select r.id, r.rank, jsonb_build_object(
        'rank', r.rank,
        'player_id', r.id,
        'nickname', r.nickname,
        'rating', r.rating,
        'division', app.division_for(r.rating),
        'played', r.played,
        'won', r.won,
        'is_me', r.id = v_uid
      ) as entry
      from ranked r
      where r.rank <= 50 or r.id = v_uid
    )
    select jsonb_build_object(
      'season', to_char(now() at time zone 'Pacific/Auckland', 'YYYY-MM'),
      'entries', (
        select coalesce(jsonb_agg(e.entry order by e.rank), '[]') from listed e where e.rank <= 50
      ),
      'me', (select e.entry from listed e where e.id = v_uid)
    )
  );
end;
$$;
revoke execute on function app.ranked_board() from public, anon;
grant execute on function app.ranked_board() to authenticated;

-- Say that Street View is not available to the caller, who cannot play on. That voids a ranked match
-- which is not decided yet: it moves no rating and pays no XP. The server cannot check it, so from a
-- player's third report in 24 hours it counts as leaving.
create or replace function app.match_report_down(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m app.matches := app.member_match(p_match_id);
  v_uid uuid := app.uid();
begin
  if not m.ranked then
    perform app.fail('not_allowed');
  end if;
  if m.status <> 'active' or v_uid not in (select app.still_in(m)) then
    return app.state_json(m.lobby_id);
  end if;

  if (
    select count(*)
    from app.rating_history h
    where h.player_id = v_uid and h.reported_down and h.played_at > now() - interval '24 hours'
  ) >= 2 then
    perform app.leave_match(m.lobby_id, v_uid);
  else
    update app.matches set voided = true where id = m.id;
    perform app.end_match(m, 'abandoned');
  end if;
  update app.rating_history set reported_down = true where match_id = m.id and player_id = v_uid;
  perform app.touch_lobby(m.lobby_id);
  return app.state_json(m.lobby_id);
end;
$$;
revoke execute on function app.match_report_down(uuid) from public, anon;
grant execute on function app.match_report_down(uuid) to authenticated;

-- API -------------------------------------------------------------------------------------------

create or replace function public.ranked_enqueue()
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.ranked_enqueue() $$;
revoke execute on function public.ranked_enqueue() from public, anon;
grant execute on function public.ranked_enqueue() to authenticated;

create or replace function public.ranked_status()
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.ranked_status() $$;
revoke execute on function public.ranked_status() from public, anon;
grant execute on function public.ranked_status() to authenticated;

create or replace function public.ranked_cancel()
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.ranked_cancel() $$;
revoke execute on function public.ranked_cancel() from public, anon;
grant execute on function public.ranked_cancel() to authenticated;

create or replace function public.ranked_board()
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.ranked_board() $$;
revoke execute on function public.ranked_board() from public, anon;
grant execute on function public.ranked_board() to authenticated;

create or replace function public.match_report_down(p_match_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app.match_report_down(p_match_id) $$;
revoke execute on function public.match_report_down(uuid) from public, anon;
grant execute on function public.match_report_down(uuid) to authenticated;

-- Tell the API to pick up the new functions.
notify pgrst, 'reload schema';
