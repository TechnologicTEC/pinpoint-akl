import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, asAnon, asUser, closePools, newUser, overlap, rpc, rpcError } from './helpers';
import {
  answerOf,
  guess,
  joinAll,
  makeLobby,
  nextRound,
  offset,
  pairUp,
  playLastRound,
  playRound,
  type RankedStatus,
  S90,
  startMatch,
  type State,
  tick,
} from './party';

type Entry = {
  rank: number;
  player_id: string;
  nickname: string;
  rating: number;
  division: string;
  played: number;
  won: number;
  is_me: boolean;
};
type Board = { season: string; entries: Entry[]; me: Entry | null };
type History = {
  player_id: string;
  match_id: string;
  opponent_id: string;
  result: string;
  rating_before: number;
  rating_after: number;
  reported_down: boolean;
};

const QUEUE_LOCK = `select pg_advisory_xact_lock(hashtextextended('ranked queue', 0))`;
const MOVE_LOCK = `select pg_advisory_xact_lock(hashtextextended('lobby move ' || $1, 0))`;
const LOBBY_LOCK = 'select from app.lobbies where id = $1 for update';

let a: string;
let b: string;
let c: string;

beforeAll(async () => {
  await resetPool();
  await seedPool(await makeAdmin());
});
beforeEach(async () => {
  [a, b, c] = [await newUser(), await newUser(), await newUser()];
});
// Whoever still waits must not be paired with a player of the next test.
afterEach(async () => {
  await admin.query('truncate app.ranked_queue');
  await admin.query('update app.site_state set db_bytes = 0');
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const enqueue = (uid: string) => rpc<RankedStatus>(uid, 'ranked_enqueue');
const status = (uid: string) => rpc<RankedStatus>(uid, 'ranked_status');
const cancel = (uid: string) => rpc<RankedStatus>(uid, 'ranked_cancel');
const board = (uid: string) => rpc<Board>(uid, 'ranked_board');
const leave = (uid: string, s: State) => rpc(uid, 'leave_lobby', { p_lobby_id: s.lobby.id });
const stateOf = (uid: string, s: State) =>
  rpc<State>(uid, 'get_lobby_state', { p_lobby_id: s.lobby.id });
const reportDown = (uid: string, s: State) =>
  rpc<State>(uid, 'match_report_down', { p_match_id: s.match!.match_id });
const changes = (s: State) => s.match!.ranked!.players.map((p) => p.change);

async function setRating(uid: string, rating: number): Promise<void> {
  await admin.query('update app.profiles set rating = $2 where id = $1', [uid, rating]);
}

async function ratingOf(uid: string): Promise<number> {
  return (await rpc<{ rating: number }>(uid, 'get_profile', { p_id: uid })).rating;
}

async function xpOf(uid: string): Promise<number> {
  return (await rpc<{ xp: number }>(uid, 'get_profile', { p_id: uid })).xp;
}

/** A new player with this rating. */
async function rated(rating: number): Promise<string> {
  const uid = await newUser();
  await setRating(uid, rating);
  return uid;
}

/** Make a waiting player one who joined the queue this many seconds ago. */
async function setWaited(uid: string, seconds: number): Promise<void> {
  await admin.query(
    'update app.ranked_queue set queued_at = now() - make_interval(secs => $2) where player_id = $1',
    [uid, seconds],
  );
}

/** Make a waiting player one who was last heard from this many seconds ago. */
async function setSilent(uid: string, seconds: number): Promise<void> {
  await admin.query(
    'update app.ranked_queue set seen_at = now() - make_interval(secs => $2) where player_id = $1',
    [uid, seconds],
  );
}

async function inQueue(): Promise<string[]> {
  const { rows } = await admin.query<{ player_id: string }>(
    'select player_id from app.ranked_queue order by queued_at',
  );
  return rows.map((row) => row.player_id);
}

/** What was broadcast on a player's own topic. */
async function toldTo(uid: string) {
  const { rows } = await admin.query<{
    event: string;
    payload: Record<string, unknown>;
    private: boolean;
  }>(
    `select event, payload, private from realtime.messages
     where topic = 'player:' || $1 and extension = 'broadcast'
     order by inserted_at`,
    [uid],
  );
  return rows;
}

/** The history of a match, its first player's row first. */
async function historyOf(s: State): Promise<History[]> {
  const { rows } = await admin.query<History>(
    `select player_id, match_id, opponent_id, result, rating_before, rating_after, reported_down
     from app.rating_history
     where match_id = $1
     order by player_id = $2 desc`,
    [s.match!.match_id, s.match!.players[0].player_id],
  );
  return rows;
}

/** Give two players this many matches against each other, `ago` (an interval) before now. */
async function addMeetings(one: string, two: string, count: number, ago: string): Promise<void> {
  await admin.query(
    `insert into app.rating_history (
       player_id, match_id, opponent_id, result, rating_before, rating_after, played_at)
     select case side when 1 then $1::uuid else $2::uuid end, gen_random_uuid(),
            case side when 1 then $2::uuid else $1::uuid end, 'draw', 1000, 1000,
            now() - $4::interval
     from generate_series(1, $3::int), generate_series(1, 2) as side`,
    [one, two, count, ago],
  );
}

/** Play to the deciding round of the match, which `winner` takes in two rounds, as they see it. */
async function playToEnd(s: State, winner: string, loser: string): Promise<State> {
  const id = s.match!.match_id;
  await playRound(s, { [winner]: answerOf(s), [loser]: null });
  const second = await nextRound(winner, id);
  return playRound(second, { [winner]: answerOf(second), [loser]: null });
}

/** Play the match until `winner` has won it and the final standings show, as they see them. */
async function winMatch(s: State, winner: string, loser: string): Promise<State> {
  await playToEnd(s, winner, loser);
  return nextRound(winner, s.match!.match_id);
}

// Ratings -----------------------------------------------------------------------------------------

test.each([
  [1000, 1000, 1, 16],
  [1000, 1000, 0, -16],
  [1000, 1200, 1, 24],
  [1200, 1000, 0, -24],
  [1000, 1200, 0.5, 8],
  [1000, 1000, 0.5, 0],
])('a %i against a %i with result %f changes by %i', async (mine, theirs, result, change) => {
  const { rows } = await admin.query<{ change: number }>(
    'select app.elo_change($1, $2, $3) as change',
    [mine, theirs, result],
  );
  expect(rows[0].change).toBe(change);
});

test.each([
  [899, 'bronze'],
  [900, 'silver'],
  [1099, 'silver'],
  [1100, 'gold'],
  [1300, 'platinum'],
  [1499, 'platinum'],
  [1500, 'diamond'],
])('%i is %s', async (rating, division) => {
  await setRating(a, rating);
  expect(await rpc(b, 'get_profile', { p_id: a })).toMatchObject({ rating, division });
});

// The queue ---------------------------------------------------------------------------------------

test('the first player waits; the second is matched at once, and the first is told', async () => {
  const waiting = await enqueue(a);
  expect(waiting).toEqual({
    status: 'waiting',
    rating: 1000,
    division: 'silver',
    played: 0,
    waited_s: 0,
    gap: 100,
    code: null,
    server_now: expect.any(String),
  });
  expect(await toldTo(a)).toEqual([]);

  const matched = await enqueue(b);
  expect(matched).toMatchObject({ status: 'matched', waited_s: null, gap: null });
  expect(matched.code).toMatch(/^[A-Z2-9]{6}$/);
  const told = await toldTo(a);
  expect(told).toEqual([{ event: 'ranked', payload: expect.any(Object), private: true }]);
  expect(Object.keys(told[0].payload)).toEqual(['id']); // Realtime's own; nothing of ours
  expect(await status(a)).toMatchObject({ status: 'matched', code: matched.code });
  expect(await inQueue()).toEqual([]);

  const s = await rpc<State>(a, 'join_lobby', { p_code: matched.code });
  expect(s.lobby).toMatchObject({ ranked: true, status: 'in_match', version: 1 });
  expect(s.members.map((m) => m.player_id)).toEqual([a, b]);
  expect(s.match).toMatchObject({
    mode: 'duel',
    map: { slug: 'auckland' },
    settings: { movement: 'move', time_limit_s: 60 },
    phase: 'guessing',
    round_no: 1,
  });
  expect(s.match!.ranked).toEqual({
    voided: false,
    players: [
      { player_id: a, rating: 1000, division: 'silver', change: null },
      { player_id: b, rating: 1000, division: 'silver', change: null },
    ],
  });
});

test('ranked_status is idle for a player who is not in the queue, and does not put them there', async () => {
  expect(await status(a)).toMatchObject({ status: 'idle', waited_s: null, gap: null, code: null });
  expect(await inQueue()).toEqual([]);
});

test('enqueueing again keeps the place in the queue; while matched it answers with the match', async () => {
  await enqueue(a);
  await setWaited(a, 20);
  expect(await enqueue(a)).toMatchObject({ status: 'waiting', waited_s: 20, gap: 500 });
  const { code } = await enqueue(b);
  expect(await enqueue(a)).toMatchObject({ status: 'matched', code });
  expect(await inQueue()).toEqual([]);
});

test('the closest rating is chosen, then the longest wait', async () => {
  const [far, near, nearLonger] = [await rated(1090), await rated(1030), await rated(970)];
  // Each pair of them has met too often, so that all three wait for the fourth player.
  for (const [one, two] of [
    [far, near],
    [far, nearLonger],
    [near, nearLonger],
  ])
    await addMeetings(one, two, 5, '1 hour');
  for (const uid of [far, near, nearLonger]) await enqueue(uid);
  await setWaited(nearLonger, 5);
  const { code } = await enqueue(a);
  expect(await status(nearLonger)).toMatchObject({ status: 'matched', code });
  expect(await inQueue()).toEqual([far, near]);

  await setWaited(far, 30); // a longer wait does not make up for a wider gap
  expect((await enqueue(b)).code).toBe((await status(near)).code);
  expect(await inQueue()).toEqual([far]);
});

test('the gap opens by 20 a second, and after 60 s anyone will do', async () => {
  const [x, y] = [await rated(1000), await rated(1300)];
  await enqueue(x);
  await setWaited(x, 9);
  expect(await enqueue(y)).toMatchObject({ status: 'waiting', gap: 100 });
  expect(await status(x)).toMatchObject({ status: 'waiting', gap: 280 });
  await setWaited(x, 10);
  expect(await status(y)).toMatchObject({ status: 'matched' }); // the one who waited longer counts

  const [low, high] = [await rated(1000), await rated(2500)];
  await enqueue(low);
  await setWaited(low, 59);
  expect(await enqueue(high)).toMatchObject({ status: 'waiting' });
  await setWaited(low, 60);
  await addMeetings(low, high, 5, '1 hour');
  expect(await status(low)).toMatchObject({ status: 'waiting', waited_s: 60, gap: null });
  await admin.query('delete from app.rating_history where player_id = any ($1)', [[low, high]]);
  expect(await status(low)).toMatchObject({ status: 'matched' });
});

test('a player not heard from for 15 s is not matched and is taken off the queue', async () => {
  await enqueue(a);
  await setSilent(a, 14);
  await status(a); // still there, and heard from again
  await setSilent(a, 15);
  expect(await enqueue(b)).toMatchObject({ status: 'waiting' });
  expect(await inQueue()).toEqual([b]);
  expect(await status(a)).toMatchObject({ status: 'idle' });

  await setSilent(b, 15);
  expect(await status(b)).toMatchObject({ status: 'idle' }); // their own late call changes nothing
});

test('ten players who enqueue at once make five matches, with nobody in two', async () => {
  const players: string[] = [];
  for (let i = 0; i < 10; i += 1) players.push(await newUser());
  // Eight of them wait for one lock together, as many as there are connections; two come right after.
  const first = overlap(
    QUEUE_LOCK,
    [],
    players.slice(0, 8).map((uid) => () => enqueue(uid)),
  );
  const last = Promise.all(players.slice(8).map(enqueue));
  expect((await first).map((r) => r.status)).toEqual(Array(8).fill('fulfilled'));
  await last;
  expect(await inQueue()).toEqual([]);
  const { rows } = await admin.query<{ lobbies: number; matches: number; players: number }>(
    `select count(distinct lp.lobby_id)::int as lobbies, count(distinct mp.match_id)::int as matches,
            count(*)::int as players
     from app.lobby_players lp
     join app.match_players mp on mp.player_id = lp.player_id
     where lp.player_id = any ($1)`,
    [players],
  );
  expect(rows).toEqual([{ lobbies: 5, matches: 5, players: 10 }]);
});

test('two waiting players who ask at once are in one match', async () => {
  await addMeetings(a, b, 5, '1 hour');
  await enqueue(a);
  await enqueue(b);
  await admin.query('delete from app.rating_history where player_id = any ($1)', [[a, b]]);
  const asked = await overlap(QUEUE_LOCK, [], [() => status(a), () => status(b)]);
  expect(asked.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const { code } = await status(a);
  expect(code).not.toBeNull();
  expect(await status(b)).toMatchObject({ status: 'matched', code });
});

test('two who have met five times in 24 hours are not paired again until later', async () => {
  await addMeetings(a, b, 4, '1 hour');
  await addMeetings(a, b, 1, '23 hours');
  await enqueue(a);
  expect(await enqueue(b)).toMatchObject({ status: 'waiting' });
  expect((await enqueue(c)).status).toBe('matched'); // others are free to meet them
  await admin.query('truncate app.ranked_queue');

  const [x, y] = [await newUser(), await newUser()];
  await addMeetings(x, y, 4, '1 hour');
  await addMeetings(x, y, 1, '24 hours');
  await enqueue(x);
  expect(await enqueue(y)).toMatchObject({ status: 'matched' });
});

test('ranked_cancel leaves the queue; after a match was made it answers matched', async () => {
  await enqueue(a);
  expect(await cancel(a)).toMatchObject({ status: 'idle', code: null });
  expect(await enqueue(b)).toMatchObject({ status: 'waiting' });
  const { code } = await enqueue(c);
  expect(await cancel(b)).toMatchObject({ status: 'matched', code });
});

test('a cancellation in the same instant as a pairing either prevents it or answers matched', async () => {
  await enqueue(a);
  const [cancelled, other] = await overlap(QUEUE_LOCK, [], [() => cancel(a), () => enqueue(b)]);
  const [mine, theirs] = [cancelled, other].map(
    (r) => (r as PromiseFulfilledResult<RankedStatus>).value,
  );
  expect([mine.status, theirs.status]).toEqual(
    mine.status === 'matched' ? ['matched', 'matched'] : ['idle', 'waiting'],
  );
  expect(mine.code).toBe(theirs.code);
});

test('enqueueing leaves an open party; during a party match it fails with match_running', async () => {
  const party = await makeLobby(a);
  await joinAll(party.lobby.code, [b, c]);
  await enqueue(a);
  expect((await stateOf(b, party)).members.map((m) => m.player_id)).toEqual([b, c]);

  const s = await startMatch(b, party.lobby.id);
  expect(await rpcError(b, 'ranked_enqueue')).toBe('match_running');
  expect((await stateOf(b, s)).match).toMatchObject({ status: 'active', i_am_in: true });
  expect(await inQueue()).toEqual([a]);
});

test('creating or joining a party leaves the queue', async () => {
  await enqueue(a);
  const party = await makeLobby(a);
  expect(await status(a)).toMatchObject({ status: 'idle' });
  await enqueue(b);
  await joinAll(party.lobby.code, [b]);
  expect(await status(b)).toMatchObject({ status: 'idle' });
  expect(await enqueue(c)).toMatchObject({ status: 'waiting' });
});

test('a player who is just moving to a party is not paired, and holds nobody up', async () => {
  await enqueue(a);
  const moving = await admin.connect();
  try {
    await moving.query('begin');
    await moving.query(MOVE_LOCK, [a]);
    expect(await enqueue(b)).toMatchObject({ status: 'waiting' });
  } finally {
    await moving.query('rollback');
    moving.release();
  }
  expect(await status(b)).toMatchObject({ status: 'matched' }); // a did not move after all
});

test('leaving a party for the queue while a waiting player joins that party blocks neither', async () => {
  const party = await makeLobby(a);
  await joinAll(party.lobby.code, [c]);
  await enqueue(b);
  const calls = await overlap<unknown>(
    LOBBY_LOCK,
    [party.lobby.id],
    [() => enqueue(a), () => rpc(b, 'join_lobby', { p_code: party.lobby.code })],
  );
  expect(calls.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  expect((await stateOf(c, party)).members.map((m) => m.player_id)).toEqual([c, b]);
  expect(await inQueue()).toEqual([a]);
});

test('ranked_enqueue refuses when All Auckland is not online, and when the site is full', async () => {
  await admin.query(`update app.maps set location_count = 149 where slug = 'auckland'`);
  expect(await rpcError(a, 'ranked_enqueue')).toBe('no_locations');
  await admin.query('select app.refresh_map_counts()');
  await admin.query('update app.site_state set db_bytes = 420 * 1024 * 1024 + 1');
  expect(await rpcError(a, 'ranked_enqueue')).toBe('server_full');
  expect(await inQueue()).toEqual([]);
});

// The ranked lobby --------------------------------------------------------------------------------

test('a stranger cannot join a ranked lobby by its code', async () => {
  const s = await pairUp(a, b);
  expect(await rpcError(c, 'join_lobby', { p_code: s.lobby.code })).toBe('unknown_lobby');
  expect((await stateOf(a, s)).members).toHaveLength(2);
});

test('rematch, update_lobby and start_match do nothing for a ranked lobby', async () => {
  const s = await pairUp(a, b);
  const p_lobby_id = s.lobby.id;
  expect(s.lobby.host_id).toBe(a);
  const settings = { p_mode: 'duel', p_map_slug: 'central', p_settings: S90 };
  expect(await rpcError(a, 'rematch', { p_lobby_id })).toBe('not_allowed');
  await winMatch(s, a, b);
  expect(await rpcError(a, 'rematch', { p_lobby_id })).toBe('not_allowed');
  expect(await rpcError(b, 'rematch', { p_lobby_id })).toBe('not_allowed');
  expect(await rpcError(a, 'update_lobby', { p_lobby_id, ...settings })).toBe('match_running');
  expect(await rpcError(a, 'start_match', { p_lobby_id })).toBe('match_running');
});

test('ranked matches do not use up the 20 parties a day', async () => {
  const s = await pairUp(a, b);
  const { rows } = await admin.query('select created_by from app.lobbies where id = $1', [
    s.lobby.id,
  ]);
  expect(rows).toEqual([{ created_by: '00000000-0000-0000-0000-000000000000' }]);
  await admin.query(
    `insert into app.lobbies (code, host_id, created_by, mode, map_id, movement, time_limit_s, rounds)
     select left(md5($1::text || n), 12), $1::uuid, $1::uuid, 'classic', m.id, 'move', 90, 5
     from app.maps m, generate_series(1, 19) as n
     where m.slug = 'central'`,
    [a],
  );
  expect((await makeLobby(a)).lobby.ranked).toBe(false); // the 20th
  expect(
    await rpcError(a, 'create_lobby', { p_mode: 'duel', p_map_slug: 'central', p_settings: S90 }),
  ).toBe('rate_limited');
});

test('after the match each player can look for the next one from where they are', async () => {
  const s = await pairUp(a, b);
  await winMatch(s, a, b);
  expect(await status(a)).toMatchObject({ status: 'idle', rating: 1016, played: 1, code: null });
  expect(await enqueue(a)).toMatchObject({ status: 'waiting' });
  expect(await enqueue(b)).toMatchObject({ status: 'matched' });
});

test('a party holds 100 matches at most, and starts none while the site is full', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b]);
  await admin.query('update app.site_state set db_bytes = 420 * 1024 * 1024 + 1');
  expect(await rpcError(a, 'start_match', { p_lobby_id: lobby.id })).toBe('server_full');
  await admin.query('update app.site_state set db_bytes = 0');

  const addMatches = (count: number) =>
    admin.query(
      `insert into app.matches (lobby_id, mode, map_id, movement, time_limit_s, rounds, phase)
       select l.id, l.mode, l.map_id, l.movement, l.time_limit_s, l.rounds, 'over'
       from app.lobbies l, generate_series(1, $2::int)
       where l.id = $1`,
      [lobby.id, count],
    );
  await addMatches(99);
  const s = await startMatch(a, lobby.id); // the 100th
  expect(s.match!.ranked).toBeNull();
  await admin.query(`update app.matches set phase = 'over' where id = $1`, [s.match!.match_id]);
  await rpc(a, 'rematch', { p_lobby_id: lobby.id });
  expect(await rpcError(a, 'start_match', { p_lobby_id: lobby.id })).toBe('rate_limited');
});

// How a match moves the ratings -------------------------------------------------------------------

test('a finished match moves both ratings by the same amount and writes two rows of history', async () => {
  await setRating(b, 1080);
  const s = await pairUp(a, b);
  const deciding = await playToEnd(s, a, b);
  expect(deciding.match).toMatchObject({ status: 'finished', phase: 'results' });
  expect(deciding.match!.ranked!.players).toEqual([
    { player_id: a, rating: 1000, division: 'silver', change: null },
    { player_id: b, rating: 1080, division: 'silver', change: null },
  ]);

  const done = await nextRound(a, s.match!.match_id);
  expect(done.match).toMatchObject({ phase: 'over', winners: [a], xp_gained: 200 });
  expect(done.match!.ranked).toEqual({
    voided: false,
    players: [
      { player_id: a, rating: 1020, division: 'silver', change: 20 },
      { player_id: b, rating: 1060, division: 'silver', change: -20 },
    ],
  });
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([1020, 1060]);
  const match_id = s.match!.match_id;
  expect(await historyOf(s)).toEqual([
    {
      player_id: a,
      match_id,
      opponent_id: b,
      result: 'win',
      rating_before: 1000,
      rating_after: 1020,
      reported_down: false,
    },
    {
      player_id: b,
      match_id,
      opponent_id: a,
      result: 'loss',
      rating_before: 1080,
      rating_after: 1060,
      reported_down: false,
    },
  ]);
});

test('level after 30 rounds is a draw', async () => {
  await setRating(b, 1100);
  const s = await pairUp(a, b);
  await admin.query(
    `update app.matches
     set round_no = 29, phase = 'results', phase_ends_at = now() - interval '1 second'
     where id = $1`,
    [s.match!.match_id],
  );
  const last = await tick(a, s.match!.match_id);
  expect(last.match!.round_no).toBe(30);
  const done = await playLastRound(last, { [a]: answerOf(last), [b]: answerOf(last) });
  expect(done.match).toMatchObject({ phase: 'over', winners: [a, b] });
  expect(changes(done)).toEqual([4, -4]); // the lower-rated player gains
  expect((await historyOf(s)).map((h) => h.result)).toEqual(['draw', 'draw']);
});

test('leaving is a loss for the leaver and a win for the other', async () => {
  const s = await pairUp(a, b);
  await guess(b, s, answerOf(s));
  await leave(a, s);
  const done = await stateOf(b, s);
  expect(done.match).toMatchObject({ status: 'finished', phase: 'over', winners: [b] });
  expect(done.match!.xp_gained).toBe(200);
  expect(changes(done)).toEqual([-16, 16]);
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([984, 1016]);
  expect((await historyOf(s)).map((h) => h.result)).toEqual(['loss', 'win']);
});

test('leaving before anybody has guessed is a loss too, though it earns nobody XP', async () => {
  const s = await pairUp(a, b);
  await leave(a, s);
  const done = await stateOf(b, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [b], xp_gained: 0 });
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([984, 1016]);
});

test.each(['create_lobby', 'join_lobby'])(
  'going to a party with %s during a ranked match is leaving it',
  async (fn) => {
    const s = await pairUp(a, b);
    const party = await makeLobby(c);
    await (fn === 'create_lobby' ? makeLobby(a) : joinAll(party.lobby.code, [a]));
    expect([await ratingOf(a), await ratingOf(b)]).toEqual([984, 1016]);
    expect((await stateOf(b, s)).match).toMatchObject({ phase: 'over', winners: [b] });
  },
);

test('deleting an account during a ranked match gives the other player the win', async () => {
  const s = await pairUp(a, b);
  await guess(a, s, answerOf(s));
  await admin.query('delete from auth.users where id = $1', [a]);
  expect(await ratingOf(b)).toBe(1016);
  expect((await historyOf(s)).map((h) => [h.player_id, h.result])).toEqual([[b, 'win']]);
});

test('both players of a live match can be deleted in one statement, whoever goes first', async () => {
  for (const guesser of [a, b]) {
    const [one, two] = guesser === a ? [a, b] : [c, await newUser()];
    const s = await pairUp(one, two);
    await guess(guesser === a ? one : two, s, answerOf(s));
    await admin.query('delete from auth.users where id = any ($1)', [[one, two]]);
    const { rows } = await admin.query('select id from app.profiles where id = any ($1)', [
      [one, two],
    ]);
    expect(rows).toEqual([]);
    expect(await historyOf(s)).toEqual([]);
  }
});

test('a player who stops guessing loses on health while the other plays on', async () => {
  const s = await pairUp(a, b);
  const done = await winMatch(s, b, a);
  expect(done.match!.players.map((p) => [p.health, p.left])).toEqual([
    [0, false],
    [6000, false],
  ]);
  expect(changes(done)).toEqual([-16, 16]);
});

test('leaving after the deciding round changes nothing: the winner still wins, in a ranked and in a party duel', async () => {
  const s = await pairUp(a, b);
  await playToEnd(s, a, b);
  await leave(a, s);
  const done = await nextRound(b, s.match!.match_id);
  expect(done.match).toMatchObject({ phase: 'over', status: 'finished', winners: [a] });
  expect(changes(done)).toEqual([16, -16]);
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([1016, 984]);
  expect(await historyOf(s)).toHaveLength(2);

  const [d, e] = [await newUser(), await newUser()];
  const party = await makeLobby(d, { mode: 'duel' });
  await joinAll(party.lobby.code, [e]);
  const duel = await startMatch(d, party.lobby.id);
  await playToEnd(duel, d, e);
  await leave(d, duel);
  const over = await nextRound(e, duel.match!.match_id);
  expect(over.match).toMatchObject({ phase: 'over', winners: [d], ranked: null });
  expect([await ratingOf(d), await ratingOf(e)]).toEqual([1000, 1000]);
  expect(await historyOf(duel)).toEqual([]);
});

test('two empty rounds leave both ratings as they were', async () => {
  const s = await pairUp(a, b);
  await playRound(s, { [a]: null, [b]: null });
  const second = await nextRound(a, s.match!.match_id);
  const done = await playRound(second, { [a]: null, [b]: null });
  expect(done.match).toMatchObject({ status: 'abandoned', phase: 'over', winners: [] });
  expect(done.match!.ranked).toMatchObject({ voided: false });
  expect(changes(done)).toEqual([0, 0]);
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([1000, 1000]);
  expect((await historyOf(s)).map((h) => h.result)).toEqual(['void', 'void']);
  expect(await status(a)).toMatchObject({ played: 0 });
});

test('no rating goes under 100', async () => {
  await setRating(a, 105);
  await setRating(b, 105);
  const s = await pairUp(a, b);
  const done = await winMatch(s, b, a);
  expect(changes(done)).toEqual([-5, 16]);
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([100, 121]);
});

// Street View is down -----------------------------------------------------------------------------

test('a Street View report voids the match: no change, no XP, both see voided true and change 0', async () => {
  const s = await pairUp(a, b);
  await guess(a, s, answerOf(s));
  const mine = await reportDown(b, s);
  const theirs = await stateOf(a, s);
  for (const seen of [mine, theirs]) {
    expect(seen.match).toMatchObject({
      status: 'abandoned',
      phase: 'over',
      winners: [],
      xp_gained: 0,
    });
    expect(seen.match!.ranked).toEqual({
      voided: true,
      players: [
        { player_id: a, rating: 1000, division: 'silver', change: 0 },
        { player_id: b, rating: 1000, division: 'silver', change: 0 },
      ],
    });
  }
  expect(mine.lobby.version).toBe(s.lobby.version + 2); // the guess and the report were both told
  expect([await xpOf(a), await xpOf(b)]).toEqual([0, 0]);
  expect((await historyOf(s)).map((h) => [h.result, h.reported_down])).toEqual([
    ['void', false],
    ['void', true],
  ]);
});

test('the third report in 24 hours counts as leaving', async () => {
  for (const voided of [true, true, false]) {
    const s = await pairUp(a, b);
    const done = await reportDown(a, s);
    expect(done.match).toMatchObject({ phase: 'over', ranked: { voided } });
    expect(done.match!.winners).toEqual(voided ? [] : [b]);
  }
  expect([await ratingOf(a), await ratingOf(b)]).toEqual([984, 1016]);

  // The other player's reports are their own, and the first of a's wears off after a day.
  expect((await reportDown(b, await pairUp(a, b))).match!.ranked!.voided).toBe(true);
  await admin.query(
    `update app.rating_history set played_at = played_at - interval '24 hours'
     where player_id = $1 and reported_down`,
    [a],
  );
  expect((await reportDown(a, await pairUp(a, b))).match!.ranked!.voided).toBe(true);
});

test('a report after the deciding round, from an outsider or in a party match has no effect', async () => {
  const s = await pairUp(a, b);
  const p_match_id = s.match!.match_id;
  expect(await rpcError(c, 'match_report_down', { p_match_id })).toBe('not_in_lobby');
  await playToEnd(s, a, b);
  const before = await stateOf(b, s);
  const after = await reportDown(b, s);
  expect({ ...after, server_now: '' }).toEqual({ ...before, server_now: '' });
  await nextRound(b, p_match_id);
  expect(changes(await reportDown(b, s))).toEqual([16, -16]);
  expect((await historyOf(s)).map((h) => h.reported_down)).toEqual([false, false]);

  const party = await makeLobby(c, { mode: 'duel' });
  await joinAll(party.lobby.code, [b]);
  const duel = await startMatch(c, party.lobby.id);
  expect(await rpcError(b, 'match_report_down', { p_match_id: duel.match!.match_id })).toBe(
    'not_allowed',
  );
  expect((await stateOf(c, duel)).match!.status).toBe('active');
});

// The season board --------------------------------------------------------------------------------

test('the season board has this Auckland month’s players by rating, with played and won, and my own rank', async () => {
  await admin.query('truncate app.rating_history');
  const [first, second, lastMonth, onlyVoid] = [
    await rated(1600),
    await rated(1250),
    await rated(1700),
    await rated(1800),
  ];
  const { rows } = await admin.query<{ season: string; start: Date }>(
    `select to_char(now() at time zone 'Pacific/Auckland', 'YYYY-MM') as season,
            date_trunc('month', now(), 'Pacific/Auckland') as start`,
  );
  const [{ season, start }] = rows;
  const add = (uid: string, results: string[], at: Date) =>
    admin.query(
      `insert into app.rating_history (
         player_id, match_id, opponent_id, result, rating_before, rating_after, played_at)
       select $1, gen_random_uuid(), $2, result, 1000, 1000, $4
       from unnest($3::text[]) as result`,
      [uid, c, results, at],
    );
  const justBefore = new Date(start.getTime() - 1000);
  await add(first, ['win', 'win', 'loss', 'draw', 'void'], start);
  await add(first, ['win'], justBefore);
  await add(second, ['loss'], start);
  await add(lastMonth, ['win'], justBefore);
  await add(onlyVoid, ['void'], start);

  const seen = await board(second);
  expect(seen.season).toBe(season);
  expect(seen.entries).toEqual([
    {
      rank: 1,
      player_id: first,
      nickname: expect.any(String),
      rating: 1600,
      division: 'diamond',
      played: 4,
      won: 2,
      is_me: false,
    },
    {
      rank: 2,
      player_id: second,
      nickname: expect.any(String),
      rating: 1250,
      division: 'gold',
      played: 1,
      won: 0,
      is_me: true,
    },
  ]);
  expect(seen.me).toEqual(seen.entries[1]);
  expect((await board(lastMonth)).me).toBeNull();
  expect(await status(first)).toMatchObject({ played: 4 });
});

test('the season board lists 50, and tells a player below them their own rank', async () => {
  await admin.query('truncate app.rating_history');
  const players: string[] = [];
  for (let i = 0; i < 51; i += 1) players.push(await rated(2000 - i));
  await admin.query(
    `insert into app.rating_history (
       player_id, match_id, opponent_id, result, rating_before, rating_after)
     select player_id, gen_random_uuid(), $2, 'win', 1000, 1000 from unnest($1::uuid[]) as player_id`,
    [players, c],
  );
  const seen = await board(players[50]);
  expect(seen.entries.map((e) => e.player_id)).toEqual(players.slice(0, 50));
  expect(seen.me).toMatchObject({ rank: 51, rating: 1950, is_me: true });
});

// A restarted round -------------------------------------------------------------------------------

test('a guess within 1 s of a restarted round is refused with round_over', async () => {
  const s = await pairUp(a, b);
  const round = { p_match_id: s.match!.match_id, p_round_no: 1 };
  const restarted = await rpc<State>(a, 'match_report_bad', round);
  const pin = offset(answerOf(restarted), 100);
  const args = { ...round, p_lat: pin.lat, p_lng: pin.lng };
  const ageTo = (seconds: number) =>
    admin.query(
      `update app.match_rounds set started_at = now() - make_interval(secs => $2)
       where match_id = $1`,
      [s.match!.match_id, seconds],
    );
  await ageTo(0.5);
  expect(await rpcError(b, 'match_guess', args)).toBe('round_over');
  await ageTo(1);
  expect((await guess(b, restarted, pin)).match!.my_guess).toEqual(pin);
});

test('server_now is the moment of the answer, also after a wait for a lock', async () => {
  const s = await pairUp(a, b);
  const holder = await admin.connect();
  await holder.query('begin');
  await holder.query(LOBBY_LOCK, [s.lobby.id]);
  const waiting = tick(a, s.match!.match_id);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const { rows } = await holder.query<{ released: Date }>('select clock_timestamp() as released');
  await holder.query('rollback');
  holder.release();
  const answered = Date.parse((await waiting).server_now);
  expect(answered).toBeGreaterThanOrEqual(rows[0].released.getTime());
});

// Access ------------------------------------------------------------------------------------------

test('every ranked function refuses anon, and no ranked table is readable', async () => {
  for (const fn of ['ranked_enqueue', 'ranked_status', 'ranked_cancel', 'ranked_board'])
    expect(await rpcError(null, fn), fn).toMatch(/permission denied/);
  expect(await rpcError(null, 'match_report_down', { p_match_id: a })).toMatch(/permission denied/);
  for (const table of ['ranked_queue', 'rating_history']) {
    const sql = `select * from app.${table}`;
    await expect(asUser(a, (client) => client.query(sql))).rejects.toThrow(/permission denied/);
    await expect(asAnon((client) => client.query(sql))).rejects.toThrow(/permission denied/);
  }
});
