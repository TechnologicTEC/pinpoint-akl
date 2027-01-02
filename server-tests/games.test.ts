import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { boundsContains, haversineM } from '../src/lib/geo';
import { scoreForDistance } from '../src/lib/scoring';
import type { Bounds, LatLng } from '../src/lib/types';
import { loadSuburbs, makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, overlap, rpc, rpcError } from './helpers';

type Settings = { movement: string; time_limit_s: number | null; rounds: number };
type MapRow = {
  slug: string;
  name: string;
  bounds: Bounds;
  scale_m: number;
  location_count: number;
  kind: string;
};
type Handle = {
  game_id: string;
  map: MapRow;
  settings: Settings;
  mode: string;
  challenge_slug: string | null;
  status: string;
};
type Round = {
  round_no: number;
  total_rounds: number;
  target: { pano_id: string };
  heading: number;
  started_at: string;
  deadline: string | null;
  server_now: string;
  total_score: number;
};
type Result = {
  round_no: number;
  actual: LatLng;
  guess: LatLng | null;
  distance_m: number | null;
  score: number;
  total_score: number;
  finished: boolean;
};
type Summary = Omit<Handle, 'status'> & {
  total_score: number;
  rounds: Result[];
  finished_at: string;
  xp_gained: number;
  new_badges: { slug: string; name: string; description: string }[];
  streak: number | null;
  medals: { suburb_name: string; medal: string }[];
};
type Profile = {
  xp: number;
  level: number;
  games_played: number;
  best_score: number;
  badges: { slug: string; awarded_at: string | null }[];
  medals: { gold: number; silver: number; bronze: number };
};

const S: Settings = { movement: 'move', time_limit_s: null, rounds: 5 };
const TIMED: Settings = { ...S, time_limit_s: 60 };
const KM_NORTH = 0.009; // about 1 km in degrees of latitude

let u: string;

beforeAll(async () => {
  const adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
  await resetPool();
  await seedPool(adminUid); // 160 locations on each map but `central` and `auckland`, which have more
});
beforeEach(async () => {
  u = await newUser();
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const start = (uid: string, slug = 'central', settings = S) =>
  rpc<Handle>(uid, 'start_game', { p_map_slug: slug, p_settings: settings });
const getRound = (uid: string, gameId: string) =>
  rpc<Round>(uid, 'get_round', { p_game_id: gameId });
const guessArgs = (gameId: string, roundNo: number, at: LatLng | null) => ({
  p_game_id: gameId,
  p_round_no: roundNo,
  p_lat: at?.lat ?? null,
  p_lng: at?.lng ?? null,
});
const submit = (uid: string, gameId: string, roundNo: number, at: LatLng | null) =>
  rpc<Result>(uid, 'submit_guess', guessArgs(gameId, roundNo, at));
const report = (uid: string, gameId: string, roundNo: number) =>
  rpc<Round>(uid, 'report_bad_location', { p_game_id: gameId, p_round_no: roundNo });
const summaryOf = (uid: string, gameId: string) =>
  rpc<Summary>(uid, 'get_summary', { p_game_id: gameId });
const profileOf = (uid: string) => rpc<Profile>(uid, 'get_profile');

/** The position that the fixture encodes in a made-up panorama ID. */
function positionOf(panoId: string): LatLng {
  const [, lat, lng] = /^mock-(-?[\d.]+),(-?[\d.]+)$/.exec(panoId)!;
  return { lat: Number(lat), lng: Number(lng) };
}

/** Answer every round of a new game with what `guessFor` makes of its position. */
async function play(
  uid: string,
  { slug, settings = S }: { slug?: string; settings?: Settings },
  guessFor: (at: LatLng) => LatLng | null,
): Promise<{ game: Handle; panoIds: string[]; results: Result[] }> {
  const game = await start(uid, slug, settings);
  const panoIds: string[] = [];
  const results: Result[] = [];
  for (let n = 1; n <= settings.rounds; n += 1) {
    const { target } = await getRound(uid, game.game_id);
    panoIds.push(target.pano_id);
    results.push(await submit(uid, game.game_id, n, guessFor(positionOf(target.pano_id))));
  }
  return { game, panoIds, results };
}

/** Make the round being played have started `seconds` earlier than it did. */
async function ageRound(gameId: string, seconds: number): Promise<void> {
  const { rowCount } = await admin.query(
    `update app.game_rounds set started_at = started_at - make_interval(secs => $2)
     where game_id = $1 and started_at is not null and guessed_at is null`,
    [gameId, seconds],
  );
  expect(rowCount).toBe(1);
}

async function locationCount(slug: string): Promise<number> {
  return (await rpc<MapRow[]>(u, 'list_maps')).find((m) => m.slug === slug)!.location_count;
}

test('a five-round game plays to a summary that adds up', async () => {
  const g = await rpc<Handle>(u, 'start_game', { p_map_slug: 'central', p_settings: S });
  expect(g).toMatchObject({ mode: 'classic', status: 'active', challenge_slug: null, settings: S });
  const results: Result[] = [];
  for (let n = 1; n <= 5; n += 1) {
    const r = await rpc<Round>(u, 'get_round', { p_game_id: g.game_id });
    expect(r).toMatchObject({ round_no: n, total_rounds: 5, deadline: null });
    expect(r.total_score).toBe(5000 * (n - 1));
    expect(r.target).toEqual({ pano_id: expect.stringMatching(/^mock-/) });
    expect(Object.keys(r.target)).toEqual(['pano_id']); // never a position
    const at = positionOf(r.target.pano_id);
    const res = await rpc<Result>(u, 'submit_guess', {
      p_game_id: g.game_id,
      p_round_no: n,
      p_lat: at.lat,
      p_lng: at.lng,
    });
    expect(res).toMatchObject({
      round_no: n,
      score: 5000,
      distance_m: 0,
      finished: n === 5,
      total_score: 5000 * n,
    });
    expect(res).toMatchObject({ actual: at, guess: at });
    results.push(res);
  }
  const s = await rpc<Summary>(u, 'get_summary', { p_game_id: g.game_id });
  expect(s).toMatchObject({ total_score: 25000, xp_gained: 250, streak: null });
  expect(s.new_badges.map((b) => b.slug).sort()).toEqual([
    'big_game',
    'first_game',
    'perfect_round',
  ]);
  expect(s.rounds).toEqual(results);
  expect(await profileOf(u)).toMatchObject({
    xp: 250,
    level: 3,
    games_played: 1,
    best_score: 25000,
  });
});

test('every answer has exactly the agreed shape', async () => {
  const g = await start(u, 'waiheke', { ...TIMED, rounds: 1 });
  const map = (await rpc<MapRow[]>(u, 'list_maps')).find((m) => m.slug === 'waiheke');
  const handle = {
    game_id: g.game_id,
    map,
    settings: { ...TIMED, rounds: 1 },
    mode: 'classic',
    challenge_slug: null,
  };
  expect(map).toMatchObject({ kind: 'official' });
  expect(g).toEqual({ ...handle, status: 'active' });
  const r = await getRound(u, g.game_id);
  expect(r).toEqual({
    round_no: 1,
    total_rounds: 1,
    target: { pano_id: expect.any(String) },
    heading: expect.any(Number),
    started_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+00:00$/),
    deadline: expect.stringMatching(/\+00:00$/),
    server_now: expect.stringMatching(/\+00:00$/),
    total_score: 0,
  });
  const result = await submit(u, g.game_id, 1, null);
  expect(result).toEqual({
    round_no: 1,
    actual: positionOf(r.target.pano_id),
    guess: null,
    distance_m: null,
    score: 0,
    total_score: 0,
    finished: true,
  });
  expect(await rpc(u, 'get_game', { p_game_id: g.game_id })).toEqual({
    ...handle,
    status: 'finished',
  });
  expect(await summaryOf(u, g.game_id)).toEqual({
    ...handle,
    total_score: 0,
    rounds: [result],
    finished_at: expect.stringMatching(/\+00:00$/),
    xp_gained: 0,
    new_badges: [{ slug: 'first_game', name: 'First game', description: 'Finish a game.' }],
    streak: null,
    medals: [],
  });
  const profile = await profileOf(u);
  expect(profile).toEqual({
    id: u,
    nickname: expect.any(String),
    avatar: 0,
    xp: 0,
    level: 1,
    rating: 1000,
    division: 'silver',
    best_streak: 0,
    daily_streak: 0,
    games_played: 1,
    best_score: 0,
    badges: expect.any(Array),
    medals: { gold: 0, silver: 0, bronze: 0 },
    is_me: true,
    is_admin: false,
    created_at: expect.stringMatching(/\+00:00$/),
    friendship: null,
    is_guest: true,
    friends: 0,
    friend_requests: 0,
  });
  expect(profile.badges[0]).toEqual({
    slug: 'first_game',
    name: 'First game',
    description: 'Finish a game.',
    awarded_at: expect.stringMatching(/\+00:00$/),
  });
});

test('a guess 1 km north scores what the TypeScript rules score', async () => {
  const { game, results } = await play(u, {}, (at) => ({ ...at, lat: at.lat + KM_NORTH }));
  for (const { actual, guess, distance_m, score } of results) {
    const metres = haversineM(actual, guess!);
    expect(metres).toBeCloseTo(1000, -1);
    expect(distance_m).toBeCloseTo(metres, 3);
    expect(score).toBe(scoreForDistance(metres, game.map.scale_m));
  }
  const total = results.reduce((sum, { score }) => sum + score, 0);
  expect(await summaryOf(u, game.game_id)).toMatchObject({
    total_score: total,
    xp_gained: Math.floor(total / 100),
  });
});

test('no guess scores 0 with a null guess and distance', async () => {
  const g = await start(u);
  await getRound(u, g.game_id);
  expect(await submit(u, g.game_id, 1, null)).toMatchObject({
    guess: null,
    distance_m: null,
    score: 0,
    total_score: 0,
    finished: false,
  });
});

test('the five locations of a game are distinct and inside the map', async () => {
  const { game, panoIds } = await play(u, { slug: 'city-centre' }, () => null);
  expect(new Set(panoIds).size).toBe(5);
  for (const panoId of panoIds)
    expect(boundsContains(game.map.bounds, positionOf(panoId))).toBe(true);
});

test('headings are whole degrees from 0 to 359, and not all the same', async () => {
  const { game_id } = await start(u, 'central', { ...S, rounds: 10 });
  const { rows } = await admin.query<{ heading: number }>(
    'select heading from app.game_rounds where game_id = $1',
    [game_id],
  );
  const headings = rows.map((r) => r.heading);
  expect(headings).toHaveLength(10);
  expect(headings.every((h) => Number.isInteger(h) && h >= 0 && h <= 359)).toBe(true);
  expect(new Set(headings).size).toBeGreaterThan(1);
});

test('get_round twice returns the same started_at', async () => {
  const g = await start(u);
  const first = await getRound(u, g.game_id);
  const { started_at } = await getRound(u, g.game_id);
  expect(started_at).toBe(first.started_at);
  expect(Math.abs(Date.parse(first.started_at) - Date.now())).toBeLessThan(10_000);
});

test('a timed round has deadline = started_at + limit; a guess 3 s late is no guess; 1 s late counts', async () => {
  const guessAfter = async (seconds: number) => {
    const g = await start(u, 'central', TIMED);
    const r = await getRound(u, g.game_id);
    expect(Date.parse(r.deadline!) - Date.parse(r.started_at)).toBe(60_000);
    await ageRound(g.game_id, seconds);
    return submit(u, g.game_id, 1, positionOf(r.target.pano_id));
  };
  expect(await guessAfter(63)).toMatchObject({ guess: null, distance_m: null, score: 0 });
  expect(await guessAfter(61)).toMatchObject({ distance_m: 0, score: 5000 });
});

test('a guess on a timed round that was never fetched counts', async () => {
  const g = await start(u, 'central', TIMED);
  expect((await submit(u, g.game_id, 1, { lat: -36.9, lng: 174.75 })).guess).toEqual({
    lat: -36.9,
    lng: 174.75,
  });
});

test('a repeat of an answered round fails with wrong_round, and a guess after the last with game_finished', async () => {
  const g = await start(u, 'central', { ...S, rounds: 2 });
  const refused = (n: number | null) =>
    rpcError(u, 'submit_guess', { ...guessArgs(g.game_id, 0, null), p_round_no: n });
  expect(await refused(2)).toBe('wrong_round');
  expect(await refused(null)).toBe('wrong_round');
  await submit(u, g.game_id, 1, null);
  expect(await refused(1)).toBe('wrong_round');
  await submit(u, g.game_id, 2, null);
  for (const n of [1, 2, 3]) expect(await refused(n)).toBe('game_finished');
  expect(await rpcError(u, 'get_round', { p_game_id: g.game_id })).toBe('game_finished');
});

/** Submit the perfect guess for round 1 twice at once. */
async function submitTwice(gameId: string): Promise<PromiseSettledResult<Result>[]> {
  const at = positionOf((await getRound(u, gameId)).target.pano_id);
  const call = () => submit(u, gameId, 1, at);
  return overlap('select from app.games where id = $1 for update', [gameId], [call, call]);
}

test('two submits of the same round at once record one result', async () => {
  const g = await start(u);
  const settled = await submitTwice(g.game_id);
  expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
  expect(settled.find((s) => s.status === 'rejected')?.reason).toMatchObject({
    message: 'wrong_round',
  });
  expect(await getRound(u, g.game_id)).toMatchObject({ round_no: 2, total_score: 5000 });
});

test('two submits of the last round at once award XP and badges once', async () => {
  const g = await start(u, 'central', { ...S, rounds: 1 });
  const settled = await submitTwice(g.game_id);
  expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
  expect(settled.find((s) => s.status === 'rejected')?.reason).toMatchObject({
    message: 'game_finished',
  });
  expect(await profileOf(u)).toMatchObject({ xp: 50, games_played: 1 });
  expect((await summaryOf(u, g.game_id)).new_badges.map((b) => b.slug)).toEqual([
    'first_game',
    'perfect_round',
  ]);
});

test('get_summary before the end fails with game_not_finished', async () => {
  const g = await start(u);
  await submit(u, g.game_id, 1, null);
  expect(await rpcError(u, 'get_summary', { p_game_id: g.game_id })).toBe('game_not_finished');
});

test("another player's game id fails with unknown_game on every game function", async () => {
  const g = await start(u);
  const other = await newUser();
  for (const [uid, p_game_id] of [
    [other, g.game_id],
    [u, randomUUID()],
  ]) {
    for (const fn of ['get_game', 'get_round', 'get_summary'])
      expect(await rpcError(uid, fn, { p_game_id })).toBe('unknown_game');
    expect(await rpcError(uid, 'submit_guess', guessArgs(p_game_id, 1, null))).toBe('unknown_game');
    expect(await rpcError(uid, 'report_bad_location', { p_game_id, p_round_no: 1 })).toBe(
      'unknown_game',
    );
  }
});

test.each([
  { rounds: 0 },
  { rounds: 11 },
  { time_limit_s: 9 },
  { time_limit_s: 601 },
  { movement: 'fly' },
])('start_game refuses settings %j', async (change) => {
  const args = { p_map_slug: 'central', p_settings: { ...S, ...change } };
  expect(await rpcError(u, 'start_game', args)).toBe('invalid_settings');
});

test('start_game refuses an unknown map', async () => {
  for (const p_map_slug of ['atlantis', null])
    expect(await rpcError(u, 'start_game', { p_map_slug, p_settings: S })).toBe('unknown_map');
});

test('start_game refuses an unknown challenge', async () => {
  const args = { p_map_slug: 'central', p_settings: S, p_challenge_slug: 'nosuch00' };
  expect(await rpcError(u, 'start_game', args)).toBe('unknown_challenge');
});

test('submit_guess refuses a pin more than 1 degree outside the All Auckland bounds, and a latitude without a longitude', async () => {
  const g = await start(u);
  const inside = { lat: -36.9, lng: 174.75 };
  for (const at of [
    { ...inside, lat: -38.13 },
    { ...inside, lat: -35.54 },
    { ...inside, lng: 173.44 },
    { ...inside, lng: 176.21 },
    { ...inside, lat: NaN },
    { ...inside, lng: Infinity },
  ])
    expect(await rpcError(u, 'submit_guess', guessArgs(g.game_id, 1, at))).toBe('invalid_guess');
  for (const half of [{ p_lat: null }, { p_lng: null }])
    expect(
      await rpcError(u, 'submit_guess', { ...guessArgs(g.game_id, 1, inside), ...half }),
    ).toBe('invalid_guess');
  // The round stays open, and a pin just inside the limit counts.
  const edge = { lat: -38.11, lng: 176.19 };
  expect(await submit(u, g.game_id, 1, edge)).toMatchObject({ round_no: 1, guess: edge });
});

test('a map with 149 verified locations fails with no_locations', async () => {
  const setVerified = (count: number) =>
    admin.query(
      `update app.locations l
       set status = case when o.position <= $1 then 'verified' else 'stale' end
       from (select ml.location_id, row_number() over (order by ml.location_id) as position
             from app.map_locations ml join app.maps m on m.id = ml.map_id
             where m.slug = 'west') o
       where l.id = o.location_id`,
      [count],
    );
  try {
    await setVerified(149);
    const args = { p_map_slug: 'west', p_settings: S };
    expect(await rpcError(u, 'start_game', args)).toBe('no_locations');
    await setVerified(150);
    expect(await start(u, 'west')).toMatchObject({ status: 'active' });
  } finally {
    await setVerified(160);
  }
});

/** Call `app.deal_locations` for a map as the owner of the schema. */
async function deal(slug: string, count: number, exclude: string[], needSuburb = false) {
  const { rows } = await admin.query<{ ids: string[] }>(
    `select app.deal_locations(m.id, $2, $3, $4) as ids from app.maps m where m.slug = $1`,
    [slug, count, exclude, needSuburb],
  );
  return rows[0].ids;
}

test('deal_locations leaves out the excluded ones, and on request those in no suburb', async () => {
  const all = await deal('waiheke', 160, []);
  expect(new Set(all).size).toBe(160);
  const [first, second, ...rest] = all;
  expect((await deal('waiheke', 158, [first, second])).sort()).toEqual(rest.sort());
  await expect(deal('waiheke', 159, [first, second])).rejects.toThrow(/^no_locations$/);

  const { rows } = await admin.query<{ id: string }>(
    'select id from app.locations where id = any ($1) and suburb_id is not null order by id',
    [all],
  );
  const inSuburb = rows.map((r) => r.id);
  expect(inSuburb.length).toBeGreaterThan(0);
  expect(inSuburb.length).toBeLessThan(160); // the grid has points in the sea
  expect((await deal('waiheke', inSuburb.length, [], true)).sort()).toEqual(inSuburb.sort());
  await expect(deal('waiheke', inSuburb.length + 1, [], true)).rejects.toThrow(/^no_locations$/);
});

test('report_bad_location swaps the round, keeps the round number, restarts the clock and marks the location stale', async () => {
  const before = await locationCount('city-centre');
  const g = await start(u, 'city-centre', TIMED);
  await submit(u, g.game_id, 1, null);
  const bad = await getRound(u, g.game_id);
  await ageRound(g.game_id, 50);

  const swapped = await report(u, g.game_id, 2);
  expect(swapped).toMatchObject({ round_no: 2, total_rounds: 5, total_score: 0 });
  expect(swapped.target.pano_id).not.toBe(bad.target.pano_id);
  expect(Date.parse(swapped.started_at)).toBeGreaterThan(Date.parse(bad.started_at));
  expect(Date.parse(swapped.deadline!) - Date.parse(swapped.started_at)).toBe(60_000);
  expect(await getRound(u, g.game_id)).toEqual({ ...swapped, server_now: expect.any(String) });

  const { rows } = await admin.query<{ id: string; status: string }>(
    'select id, status from app.locations where pano_id = $1',
    [bad.target.pano_id],
  );
  expect(rows).toEqual([{ id: expect.any(String), status: 'stale' }]);
  expect(await locationCount('city-centre')).toBe(before - 1);

  // The new location is not one of the game's others.
  const dealt = async (gameIds: string[]) =>
    (
      await admin.query<{ location_id: string }>(
        'select location_id from app.game_rounds where game_id = any ($1)',
        [gameIds],
      )
    ).rows.map((r) => r.location_id);
  expect(new Set(await dealt([g.game_id])).size).toBe(5);

  // The stale location is never dealt again.
  const later: string[] = [];
  for (let i = 0; i < 20; i += 1)
    later.push((await start(u, 'city-centre', { ...S, rounds: 10 })).game_id);
  expect(await dealt(later)).toHaveLength(200);
  expect(await dealt(later)).not.toContain(rows[0].id);
  expect(await deal('city-centre', before - 1, [])).not.toContain(rows[0].id);

  const at = positionOf(swapped.target.pano_id);
  expect(await submit(u, g.game_id, 2, at)).toMatchObject({ actual: at, score: 5000 });
});

test('a round says what time it is on the server, so that a client can tell how long is left', async () => {
  const g = await start(u, 'central', TIMED);
  const first = await getRound(u, g.game_id);
  expect(first.server_now).toBe(first.started_at);
  await ageRound(g.game_id, 50);

  const again = await getRound(u, g.game_id);
  const left = Date.parse(again.deadline!) - Date.parse(again.server_now);
  expect(left).toBeGreaterThan(5_000);
  expect(left).toBeLessThanOrEqual(10_000);
});

test('report_bad_location works only on the round being played', async () => {
  const g = await start(u, 'central', { ...S, rounds: 1 });
  const refused = (p_round_no: number) =>
    rpcError(u, 'report_bad_location', { p_game_id: g.game_id, p_round_no });
  expect(await refused(2)).toBe('wrong_round');
  await submit(u, g.game_id, 1, null);
  expect(await refused(1)).toBe('game_finished');
});

test('a report on a location that was rejected since it was dealt leaves it rejected', async () => {
  const g = await start(u);
  const { pano_id } = (await getRound(u, g.game_id)).target;
  const { rows } = await admin.query<{ id: string }>(
    `update app.locations set status = 'rejected', pano_id = null where pano_id = $1 returning id`,
    [pano_id],
  );
  expect((await report(u, g.game_id, 1)).target.pano_id).toMatch(/^mock-/);
  const after = await admin.query('select status from app.locations where id = $1', [rows[0].id]);
  expect(after.rows).toEqual([{ status: 'rejected' }]);
});

test('reports at the same time are all counted', async () => {
  const reports = await Promise.all(
    Array.from({ length: 4 }, async () => {
      const uid = await newUser();
      const g = await start(uid, 'east');
      return () => report(uid, g.game_id, 1);
    }),
  );
  const settled = await overlap('select from app.maps for no key update', [], reports);
  expect(settled.map((s) => s.status)).toEqual(Array(4).fill('fulfilled'));
  const { rows } = await admin.query<{ verified: number }>(
    `select count(*)::int as verified
     from app.map_locations ml
     join app.maps m on m.id = ml.map_id
     join app.locations l on l.id = ml.location_id
     where m.slug = 'east' and l.status = 'verified'`,
  );
  expect(rows[0].verified).toBeLessThan(160);
  expect(await locationCount('east')).toBe(rows[0].verified);
});

test('my_games lists the caller’s games newest first with status and round', async () => {
  const mine = (args = {}) => rpc<Record<string, unknown>[]>(u, 'my_games', args);
  expect(await mine()).toEqual([]);
  const old = await play(u, { settings: { ...S, rounds: 1 } }, (at) => at);
  const open = await start(u, 'waiheke');
  await submit(u, open.game_id, 1, null);
  await start(await newUser()); // someone else's

  const time = expect.stringMatching(/\+00:00$/);
  const newest = {
    game_id: open.game_id,
    map_slug: 'waiheke',
    map_name: 'Waiheke and Gulf',
    mode: 'classic',
    status: 'active',
    total_score: 0,
    round_no: 2,
    total_rounds: 5,
    created_at: time,
    finished_at: null,
  };
  const oldest = {
    game_id: old.game.game_id,
    map_slug: 'central',
    map_name: 'Central Isthmus',
    mode: 'classic',
    status: 'finished',
    total_score: 5000,
    round_no: 1,
    total_rounds: 1,
    created_at: time,
    finished_at: time,
  };
  expect(await mine()).toEqual([newest, oldest]);
  expect(await mine({ p_limit: 1 })).toEqual([newest]);
  expect(await mine({ p_limit: -1 })).toEqual([]);
});

test('my_games returns 20 games unless asked, and at most 50', async () => {
  await admin.query(
    `insert into app.games (player_id, map_id, mode, movement, rounds)
     select $1, m.id, 'classic', 'move', 5
     from app.maps m, generate_series(1, 51) where m.slug = 'central'`,
    [u],
  );
  const count = async (args = {}) => (await rpc<unknown[]>(u, 'my_games', args)).length;
  expect([await count(), await count({ p_limit: null })]).toEqual([20, 20]);
  expect(await count({ p_limit: 1000 })).toBe(50);
});

test('the profile has the badges that the summary announced, and no others', async () => {
  const { game } = await play(u, {}, (at) => at);
  const { badges } = await profileOf(u);
  expect(badges.filter((b) => b.awarded_at !== null).map((b) => b.slug)).toEqual(
    (await summaryOf(u, game.game_id)).new_badges.map((b) => b.slug),
  );
});

test('a second perfect game awards no badge twice', async () => {
  const first = await play(u, {}, (at) => at);
  const { badges } = await profileOf(u);
  const second = await play(u, {}, (at) => at);
  expect(await summaryOf(u, second.game.game_id)).toMatchObject({ xp_gained: 250, new_badges: [] });
  expect(await profileOf(u)).toMatchObject({ xp: 500, games_played: 2, badges });
  // The first game's summary still shows what that game earned.
  expect((await summaryOf(u, first.game.game_id)).new_badges).toHaveLength(3);
});

test('a ten-round game counts as played, but not for best score or Twenty thousand', async () => {
  const { game } = await play(u, { settings: { ...S, rounds: 10 } }, (at) => at);
  const s = await summaryOf(u, game.game_id);
  expect(s).toMatchObject({ total_score: 50000, xp_gained: 500 });
  expect(s.new_badges.map((b) => b.slug)).toEqual(['first_game', 'perfect_round']);
  expect(await profileOf(u)).toMatchObject({ xp: 500, games_played: 1, best_score: 0 });
});

test('finishing a game updates when the player was last seen', async () => {
  const lastSeen = async () =>
    (
      await admin.query<{ recent: boolean }>(
        `select last_seen_at > now() - interval '1 minute' as recent
         from app.profiles where id = $1`,
        [u],
      )
    ).rows[0].recent;
  await admin.query(`update app.profiles set last_seen_at = now() - interval '1 day' where id = $1`, [
    u,
  ]);
  const g = await start(u, 'central', { ...S, rounds: 1 });
  expect(await lastSeen()).toBe(false);
  await submit(u, g.game_id, 1, null);
  expect(await lastSeen()).toBe(true);
});

test('players can execute only the rule functions that have a wrapper in public or that a policy calls', async () => {
  const { rows } = await admin.query<{ name: string }>(
    `select p.proname as name from pg_proc p
     where p.pronamespace = 'app'::regnamespace
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not exists (select from pg_proc w
                       where w.pronamespace = 'public'::regnamespace and w.proname = p.proname)`,
  );
  expect(rows).toEqual([{ name: 'can_use_topic' }]); // Realtime's policies run as the player
});
