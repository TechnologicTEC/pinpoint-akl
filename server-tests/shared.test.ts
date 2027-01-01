import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { LatLng } from '../src/lib/types';
import { makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, rpc, rpcError } from './helpers';

type Settings = { movement: string; time_limit_s: number | null; rounds: number };
type Handle = {
  game_id: string;
  map: { slug: string };
  settings: Settings;
  mode: string;
  challenge_slug: string | null;
  status: string;
};
type Round = { round_no: number; target: { pano_id: string } };
type Summary = { challenge_slug: string | null; new_badges: { slug: string }[] };
type Challenge = {
  slug: string;
  map: { slug: string };
  settings: Settings;
  daily_date: string | null;
  creator_nickname: string | null;
  is_creator: boolean;
  players: number;
  my_game: { game_id: string; status: string; total_score: number } | null;
};
type Results = {
  challenge: Challenge;
  entries: {
    rank: number;
    player_id: string;
    nickname: string;
    total_score: number;
    round_scores: number[];
    finished_at: string;
    is_me: boolean;
  }[];
};
type Leaderboard = {
  entries: {
    rank: number;
    player_id: string;
    nickname: string;
    level: number;
    total_score: number;
    finished_at: string;
    is_me: boolean;
  }[];
  me: { rank: number; total_score: number } | null;
};

const S: Settings = { movement: 'nomove', time_limit_s: 60, rounds: 5 };
const UTC_TIME = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+00:00$/);
const TODAY = `(now() at time zone 'Pacific/Auckland')::date`;

let u: string;

/** Remove every game and challenge, today's daily included. */
async function clearPlay(): Promise<void> {
  await admin.query('delete from app.games');
  await admin.query('delete from app.challenges');
}

beforeAll(async () => {
  await resetPool();
  await seedPool(await makeAdmin());
});
beforeEach(async () => {
  await clearPlay();
  u = await newUser();
});
afterAll(async () => {
  await clearPlay();
  await resetPool();
  await closePools();
});

const create = (uid: string, settings: Record<string, unknown> = S) =>
  rpc<Challenge>(uid, 'create_challenge', { p_map_slug: 'central', p_settings: settings });
const startArgs = (slug: string) => ({
  p_map_slug: null,
  p_settings: null,
  p_challenge_slug: slug,
});
const start = (uid: string, slug: string) => rpc<Handle>(uid, 'start_game', startArgs(slug));
const daily = (uid: string) => rpc<Challenge>(uid, 'get_daily');
const challengeOf = (uid: string, slug: string) =>
  rpc<Challenge>(uid, 'get_challenge', { p_slug: slug });
const resultsOf = (uid: string, slug: string) =>
  rpc<Results>(uid, 'challenge_results', { p_slug: slug });
const getRound = (uid: string, gameId: string) =>
  rpc<Round>(uid, 'get_round', { p_game_id: gameId });
const submit = (uid: string, gameId: string, roundNo: number, at: LatLng | null) =>
  rpc(uid, 'submit_guess', {
    p_game_id: gameId,
    p_round_no: roundNo,
    p_lat: at?.lat ?? null,
    p_lng: at?.lng ?? null,
  });
const streakOf = async (uid: string) =>
  (await rpc<{ daily_streak: number }>(uid, 'get_profile')).daily_streak;
const nicknameOf = async (uid: string) =>
  (await rpc<{ nickname: string }>(uid, 'get_profile')).nickname;

/** The position that the fixture encodes in a made-up panorama ID. */
function positionOf(panoId: string): LatLng {
  const [lat, lng] = panoId.replace('mock-', '').split(',').map(Number);
  return { lat, lng };
}

/** Play a game to its end: a perfect guess on the first `perfect` rounds, no guess on the rest. */
async function finish(uid: string, gameId: string, perfect = 0): Promise<string[]> {
  const panoIds: string[] = [];
  for (let n = 1; n <= 5; n += 1) {
    const { target } = await getRound(uid, gameId);
    panoIds.push(target.pano_id);
    await submit(uid, gameId, n, n <= perfect ? positionOf(target.pano_id) : null);
  }
  return panoIds;
}

/** Play a whole challenge, and return the panoramas it showed. */
async function play(uid: string, slug: string, perfect = 0): Promise<string[]> {
  return finish(uid, (await start(uid, slug)).game_id, perfect);
}

/** Run `calls` while `lockSql` holds a lock that they all need, so that they truly overlap. */
async function overlap<T>(
  lockSql: string,
  params: unknown[],
  calls: (() => Promise<T>)[],
): Promise<PromiseSettledResult<T>[]> {
  const holder = await admin.connect();
  let results: Promise<PromiseSettledResult<T>[]>;
  try {
    await holder.query('begin');
    await holder.query(lockSql, params);
    results = Promise.allSettled(calls.map((call) => call()));
    await expect
      .poll(async () => {
        const { rows } = await admin.query<{ waiting: number }>(
          `select count(*)::int as waiting from pg_stat_activity
           where usename = 'authenticator' and wait_event_type = 'Lock'`,
        );
        return rows[0].waiting;
      })
      .toBe(calls.length);
  } finally {
    await holder.query('rollback');
    holder.release();
  }
  return results;
}
const LOCK_PROFILE = 'select from app.profiles where id = $1 for update';

// Challenges --------------------------------------------------------------------------------------

test('create_challenge fixes five locations and a slug; two players get the same five in order', async () => {
  const c = await create(u, { ...S, rounds: 3 });
  expect(c).toEqual({
    slug: expect.stringMatching(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/),
    map: expect.objectContaining({ slug: 'central', online: true }),
    settings: S, // five rounds, whatever was asked
    daily_date: null,
    creator_nickname: await nicknameOf(u),
    is_creator: true,
    players: 0,
    my_game: null,
  });

  const [a, b] = [await newUser(), await newUser()];
  const game = await start(a, c.slug);
  expect(game).toMatchObject({
    map: { slug: 'central' },
    settings: S,
    mode: 'challenge',
    challenge_slug: c.slug,
    status: 'active',
  });
  const panoIds = await finish(a, game.game_id);
  expect(new Set(panoIds).size).toBe(5);
  expect(await play(b, c.slug)).toEqual(panoIds);

  expect(await rpc<Summary>(a, 'get_summary', { p_game_id: game.game_id })).toMatchObject({
    challenge_slug: c.slug,
  });
  expect(await challengeOf(a, c.slug)).toEqual({
    ...c,
    is_creator: false,
    players: 2,
    my_game: { game_id: game.game_id, status: 'finished', total_score: 0 },
  });
});

test('create_challenge accepts settings without rounds, and refuses an unknown map or bad settings', async () => {
  const { movement, time_limit_s } = S;
  expect((await create(u, { movement, time_limit_s })).settings).toEqual(S);
  const refused = (args: Record<string, unknown>) =>
    rpcError(u, 'create_challenge', { p_map_slug: 'central', p_settings: S, ...args });
  expect(await refused({ p_map_slug: 'atlantis' })).toBe('unknown_map');
  for (const p_settings of [null, [], { ...S, movement: 'fly' }, { ...S, time_limit_s: 9 }])
    expect(await refused({ p_settings })).toBe('invalid_settings');
});

test('the creator sees results at once; a player sees them only after finishing; a stranger never', async () => {
  const { slug } = await create(u);
  const refused = (uid: string) => rpcError(uid, 'challenge_results', { p_slug: slug });
  expect((await resultsOf(u, slug)).entries).toEqual([]);

  const [player, stranger] = [await newUser(), await newUser()];
  expect(await refused(player)).toBe('not_allowed');
  const { game_id } = await start(player, slug);
  expect(await refused(player)).toBe('not_allowed');
  await finish(player, game_id);
  expect((await resultsOf(player, slug)).entries).toHaveLength(1);
  expect(await refused(stranger)).toBe('not_allowed');
});

test('challenge_results ranks by total with round scores, and marks the caller', async () => {
  const { slug } = await create(u);
  const [low, high, tied, unfinished] = await Promise.all(Array.from({ length: 4 }, newUser));
  await play(low, slug, 1);
  await play(high, slug, 3);
  await play(tied, slug, 3); // finished after `high`
  await start(unfinished, slug);

  const entry = async (uid: string, rank: number, perfect: number) => ({
    rank,
    player_id: uid,
    nickname: await nicknameOf(uid),
    total_score: 5000 * perfect,
    round_scores: [1, 2, 3, 4, 5].map((n) => (n <= perfect ? 5000 : 0)),
    finished_at: UTC_TIME,
    is_me: uid === low,
  });
  const results = await resultsOf(low, slug);
  expect(results.entries).toEqual([
    await entry(high, 1, 3),
    await entry(tied, 2, 3),
    await entry(low, 3, 1),
  ]);
  expect(results.challenge).toEqual(await challengeOf(low, slug));
  expect(results.challenge.players).toBe(4);
});

test('starting a challenge twice resumes the same game, then fails with already_played once finished', async () => {
  const { slug } = await create(u);
  const first = await start(u, slug);
  await submit(u, first.game_id, 1, null);
  expect(await start(u, slug)).toEqual(first);
  expect(await getRound(u, first.game_id)).toMatchObject({ round_no: 2 });
  for (const n of [2, 3, 4, 5]) await submit(u, first.game_id, n, null);
  expect(await rpcError(u, 'start_game', startArgs(slug))).toBe('already_played');
});

test('starting a challenge twice at once makes one game', async () => {
  const { slug } = await create(u);
  const call = () => start(u, slug);
  const [a, b] = await overlap(LOCK_PROFILE, [u], [call, call]);
  expect(a).toMatchObject({ status: 'fulfilled', value: { challenge_slug: slug } });
  expect(b).toEqual(a);
  expect((await challengeOf(u, slug)).players).toBe(1);
});

test('start_game with an unknown challenge slug fails with unknown_challenge', async () => {
  expect(await rpcError(u, 'start_game', startArgs('nosuch00'))).toBe('unknown_challenge');
  for (const fn of ['get_challenge', 'challenge_results'])
    expect(await rpcError(u, fn, { p_slug: 'nosuch00' })).toBe('unknown_challenge');
});

test('a bad location in a challenge is replaced for the player who reports it only', async () => {
  const { slug } = await create(u);
  const other = await newUser();
  const { game_id } = await start(u, slug);
  const bad = (await getRound(u, game_id)).target.pano_id;
  const swapped = await rpc<Round>(u, 'report_bad_location', { p_game_id: game_id, p_round_no: 1 });
  expect(swapped.target.pano_id).not.toBe(bad);
  const mine = await finish(u, game_id);
  const theirs = await play(other, slug);
  expect(theirs[0]).toBe(bad);
  expect(mine).toEqual([swapped.target.pano_id, ...theirs.slice(1)]);
});

test('the 31st challenge in a day fails with rate_limited', async () => {
  for (let i = 0; i < 29; i += 1) await create(u);
  // Two at once for the last place: only one gets it.
  const call = () => create(u);
  const settled = await overlap(LOCK_PROFILE, [u], [call, call]);
  expect(settled.map((s) => s.status).sort()).toEqual(['fulfilled', 'rejected']);
  const args = { p_map_slug: 'central', p_settings: S };
  expect(await rpcError(u, 'create_challenge', args)).toBe('rate_limited');
  expect((await create(await newUser())).players).toBe(0); // the limit is per player

  await admin.query(
    `update app.challenges set created_at = now() - interval '25 hours'
     where id = (select min(id) from app.challenges where creator = $1)`,
    [u],
  );
  await create(u);
  expect(await rpcError(u, 'create_challenge', args)).toBe('rate_limited');
});

// The daily ---------------------------------------------------------------------------------------

test('get_daily returns the same challenge to everyone on the same Auckland day: auckland, move, 180 s, 5 rounds', async () => {
  const c = await daily(u);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format();
  expect(c).toEqual({
    slug: expect.stringMatching(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/),
    map: expect.objectContaining({ slug: 'auckland' }),
    settings: { movement: 'move', time_limit_s: 180, rounds: 5 },
    daily_date: today,
    creator_nickname: null,
    is_creator: false,
    players: 0,
    my_game: null,
  });
  expect(await daily(await newUser())).toEqual(c);
  await admin.query('update app.challenges set daily_date = daily_date - 1');
  expect((await daily(u)).slug).not.toBe(c.slug);
});

test('two first callers at once create one daily', async () => {
  const other = await newUser();
  // The lock lets both look for today's daily and find none, then holds back what they insert.
  const settled = await overlap(
    'lock table app.challenges in share mode',
    [],
    [() => daily(u), () => daily(other)],
  );
  const [a, b] = settled.map((s) => (s.status === 'fulfilled' ? s.value : s.reason));
  expect(a).toMatchObject({ daily_date: expect.any(String) });
  expect(b).toEqual(a);
  const { rows } = await admin.query('select slug from app.challenges');
  expect(rows).toEqual([{ slug: a.slug }]);
});

test('the daily is one attempt: my_game shows it and a second start fails', async () => {
  const { slug } = await daily(u);
  expect(await rpcError(u, 'challenge_results', { p_slug: slug })).toBe('not_allowed');
  const game = await start(u, slug);
  expect(game).toMatchObject({ mode: 'daily', challenge_slug: slug, map: { slug: 'auckland' } });
  expect((await daily(u)).my_game).toEqual({
    game_id: game.game_id,
    status: 'active',
    total_score: 0,
  });
  await finish(u, game.game_id, 2);
  expect(await daily(u)).toMatchObject({
    players: 1,
    my_game: { game_id: game.game_id, status: 'finished', total_score: 10000 },
  });
  expect(await rpcError(u, 'start_game', startArgs(slug))).toBe('already_played');
  expect((await resultsOf(u, slug)).entries).toHaveLength(1);
  expect((await daily(await newUser())).my_game).toBeNull();
});

/** Play today's daily, and return the badges that it gave. */
async function playDaily(): Promise<string[]> {
  const { game_id } = await start(u, (await daily(u)).slug);
  await finish(u, game_id);
  const { new_badges } = await rpc<Summary>(u, 'get_summary', { p_game_id: game_id });
  return new_badges.map((b) => b.slug);
}

/** Let days go by: today has no daily yet, and the player's last one was `days` earlier. */
async function passDays(days: number): Promise<void> {
  await clearPlay();
  await admin.query('update app.profiles set daily_last = daily_last - $2::int where id = $1', [
    u,
    days,
  ]);
}

test('daily streak: day 1 -> 1, next day -> 2, a missed day -> back to 1; seven in a row awards daily_7', async () => {
  await playDaily();
  expect(await streakOf(u)).toBe(1);
  await passDays(1);
  expect(await streakOf(u)).toBe(1); // still alive until today ends
  await playDaily();
  expect(await streakOf(u)).toBe(2);
  await passDays(2);
  expect(await streakOf(u)).toBe(0);
  await playDaily();
  expect(await streakOf(u)).toBe(1);

  for (let day = 2; day <= 8; day += 1) {
    await passDays(1);
    expect(await playDaily()).toEqual(day === 7 ? ['daily_7'] : []);
    expect(await streakOf(u)).toBe(day);
  }
});

test('only the daily counts towards the daily streak', async () => {
  await play(u, (await create(u)).slug);
  expect(await streakOf(u)).toBe(0);
});

test('a daily finished after midnight counts for its own day, and one older than that not at all', async () => {
  /** Start the daily, and finish it `days` days later. */
  const finishLate = async (days: number) => {
    const { game_id } = await start(u, (await daily(u)).slug);
    await admin.query('update app.challenges set daily_date = daily_date - $1::int', [days]);
    await finish(u, game_id);
  };
  const lastDaily = async () => {
    const { rows } = await admin.query<{ days_ago: number | null }>(
      `select ${TODAY} - daily_last as days_ago from app.profiles where id = $1`,
      [u],
    );
    return rows[0].days_ago;
  };
  await finishLate(2);
  expect(await lastDaily()).toBeNull();
  await finishLate(1);
  expect(await lastDaily()).toBe(1);
  await playDaily();
  expect([await lastDaily(), await streakOf(u)]).toEqual([0, 2]);
});

test("finishing yesterday's daily after today's leaves the streak alone", async () => {
  const old = await start(u, (await daily(u)).slug);
  await admin.query('update app.challenges set daily_date = daily_date - 1');
  await admin.query(
    `update app.profiles set daily_streak = 3, daily_last = ${TODAY} - 1 where id = $1`,
    [u],
  );
  await playDaily();
  expect(await streakOf(u)).toBe(4);
  await finish(u, old.game_id);
  expect(await streakOf(u)).toBe(4);
});

// Leaderboards ------------------------------------------------------------------------------------

const board = (uid: string, period = 'all', slug = 'west', movement = 'move') =>
  rpc<Leaderboard>(uid, 'leaderboard', {
    p_map_slug: slug,
    p_movement: movement,
    p_period: period,
  });
const scoresOn = async (period?: string) =>
  (await board(u, period)).entries.map((e) => e.total_score);

/** Save a game as if it had been played. `finishedAt` is an SQL expression. */
async function addGame(
  uid: string,
  score: number,
  change: Partial<Record<'map' | 'mode' | 'movement' | 'status' | 'finishedAt', string>> & {
    rounds?: number;
  } = {},
): Promise<void> {
  const { map = 'west', mode = 'classic', movement = 'move', status = 'finished' } = change;
  await admin.query(
    `insert into app.games (player_id, map_id, mode, movement, rounds, status, total_score, finished_at)
     select $1, m.id, $3, $4, $5, $6, $7, ${change.finishedAt ?? 'now()'}
     from app.maps m where m.slug = $2`,
    [uid, map, mode, movement, change.rounds ?? 5, status, score],
  );
}

test('leaderboard keeps each player’s best game only, sorted, with ranks and me', async () => {
  const [a, b, c] = await Promise.all(Array.from({ length: 3 }, newUser));
  await admin.query('update app.profiles set xp = 200 where id = $1', [a]);
  await addGame(a, 9000);
  await addGame(a, 12000, { finishedAt: `now() - interval '1 minute'` });
  await addGame(a, 7000);
  await addGame(b, 15000);
  await addGame(c, 12000, { finishedAt: `now() - interval '2 minutes'` }); // ties with `a`, earlier

  const entry = async (uid: string, rank: number, total_score: number, level: number) => ({
    rank,
    player_id: uid,
    nickname: await nicknameOf(uid),
    level,
    total_score,
    finished_at: UTC_TIME,
    is_me: uid === a,
  });
  expect(await board(a)).toEqual({
    entries: [await entry(b, 1, 15000, 1), await entry(c, 2, 12000, 1), await entry(a, 3, 12000, 3)],
    me: { rank: 3, total_score: 12000 },
  });
  expect((await board(u)).me).toBeNull();
});

test('leaderboard ignores unfinished games, 3-round games, other maps, other movements, dailies and challenges', async () => {
  await addGame(u, 20000, { status: 'active', finishedAt: 'null' });
  await addGame(u, 15000, { rounds: 3 });
  await addGame(u, 20000, { map: 'east' });
  await addGame(u, 20000, { movement: 'nmpz' });
  await addGame(u, 20000, { mode: 'daily' });
  await addGame(u, 20000, { mode: 'challenge' });
  expect(await board(u)).toEqual({ entries: [], me: null });
  await addGame(u, 100);
  expect(await scoresOn()).toEqual([100]);
});

test('leaderboard periods: a game finished 8 days ago is in all, not in week or day', async () => {
  await addGame(u, 20000, { finishedAt: `now() - interval '8 days'` });
  for (const period of ['week', 'day'])
    expect(await board(u, period)).toEqual({ entries: [], me: null });
  await addGame(u, 5000);
  expect(await scoresOn('all')).toEqual([20000]);
  expect(await scoresOn('week')).toEqual([5000]); // the best inside the period
  expect(await scoresOn('day')).toEqual([5000]);
});

test('a leaderboard day starts at midnight in Auckland, and a week on Monday', async () => {
  const midnight = `(${TODAY})::timestamp at time zone 'Pacific/Auckland'`;
  const monday = `(${TODAY} - (extract(isodow from ${TODAY})::int - 1))::timestamp at time zone 'Pacific/Auckland'`;
  for (const [period, startsAt] of [
    ['day', midnight],
    ['week', monday],
  ]) {
    await clearPlay();
    await addGame(u, 20000, { finishedAt: `${startsAt} - interval '1 second'` });
    await addGame(u, 5000, { finishedAt: startsAt });
    expect(await scoresOn(period)).toEqual([5000]);
  }
});

test('leaderboard refuses an unknown map, movement or period', async () => {
  const refused = (args: Record<string, unknown>) =>
    rpcError(u, 'leaderboard', { p_map_slug: 'west', p_movement: 'move', p_period: 'all', ...args });
  for (const bad of ['nowhere', null]) {
    expect(await refused({ p_map_slug: bad })).toBe('unknown_map');
    expect(await refused({ p_movement: bad })).toBe('invalid_settings');
    expect(await refused({ p_period: bad })).toBe('invalid_settings');
  }
});

test('me is returned with its true rank when outside the top 50', async () => {
  const others = await Promise.all(Array.from({ length: 54 }, newUser));
  await Promise.all(others.map((uid, i) => addGame(uid, 10000 + i)));
  await addGame(u, 9000);
  const { entries, me } = await board(u);
  expect(entries.map((e) => e.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  expect(entries[49].total_score).toBe(10004);
  expect(entries.some((e) => e.is_me)).toBe(false);
  expect(me).toEqual({ rank: 55, total_score: 9000 });
});
