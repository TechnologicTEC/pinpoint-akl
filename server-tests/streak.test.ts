import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { haversineM } from '../src/lib/geo';
import type { LatLng } from '../src/lib/types';
import { loadSuburbs, makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, overlap, rpc, rpcError } from './helpers';

type Handle = { game_id: string };
type Round = { round_no: number; total_rounds: number; target: { pano_id: string } };
type StreakResult = {
  round_no: number;
  correct: boolean;
  actual: LatLng;
  guess: LatLng;
  actual_suburb: { id: string; name: string; paths: LatLng[][] };
  guess_suburb: { id: string; name: string } | null;
  streak: number;
  finished: boolean;
  best_streak: number;
};
type Summary = {
  streak: number;
  xp_gained: number;
  total_score: number;
  rounds: { guess: LatLng | null; distance_m: number }[];
  new_badges: { slug: string }[];
};
type Profile = { xp: number; best_streak: number; games_played: number; best_score: number };

const ONEROA = { lat: -36.779, lng: 175.0088 }; // on Waiheke, so never an answer on `central`
const GULF = { lat: -36.7, lng: 174.95 }; // kilometres from any suburb
const TAKAPUNA_SEA = { lat: -36.79, lng: 174.7794 }; // 143 m off the beach

let u: string;

beforeAll(async () => {
  const adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
  await resetPool();
  await seedPool(adminUid);
});
beforeEach(async () => {
  u = await newUser();
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const startStreak = async (uid: string, slug = 'central') =>
  (await rpc<Handle>(uid, 'start_streak', { p_map_slug: slug })).game_id;
const startClassic = async (uid: string, slug = 'central') =>
  (
    await rpc<Handle>(uid, 'start_game', {
      p_map_slug: slug,
      p_settings: { movement: 'move', time_limit_s: null, rounds: 1 },
    })
  ).game_id;
const getRound = (uid: string, gameId: string) =>
  rpc<Round>(uid, 'get_round', { p_game_id: gameId });
const guessArgs = (gameId: string, roundNo: number, at: LatLng) => ({
  p_game_id: gameId,
  p_round_no: roundNo,
  p_lat: at.lat,
  p_lng: at.lng,
});
const guess = (uid: string, gameId: string, roundNo: number, at: LatLng) =>
  rpc<StreakResult>(uid, 'submit_streak_guess', guessArgs(gameId, roundNo, at));
const report = (uid: string, gameId: string, roundNo = 1) =>
  rpc<Round>(uid, 'report_bad_location', { p_game_id: gameId, p_round_no: roundNo });
const summaryOf = (uid: string, gameId: string) =>
  rpc<Summary>(uid, 'get_summary', { p_game_id: gameId });
const profileOf = (uid: string) => rpc<Profile>(uid, 'get_profile');

/** The position that the fixture encodes in a made-up panorama ID. */
function positionOf(panoId: string): LatLng {
  const [lat, lng] = panoId.replace('mock-', '').split(',').map(Number);
  return { lat, lng };
}

/** Fetch the round being played, and return the position of its answer. */
const answerOf = async (uid: string, gameId: string) =>
  positionOf((await getRound(uid, gameId)).target.pano_id);

/** Start a streak, name `right` suburbs, then pin Waiheke to end it. */
async function playStreak(uid: string, right: number): Promise<string> {
  const gameId = await startStreak(uid);
  for (let n = 1; n <= right; n += 1)
    expect(await guess(uid, gameId, n, await answerOf(uid, gameId))).toMatchObject({
      round_no: n,
      correct: true,
      streak: n,
      finished: false,
    });
  await getRound(uid, gameId);
  expect(await guess(uid, gameId, right + 1, ONEROA)).toMatchObject({
    correct: false,
    streak: right,
    finished: true,
  });
  return gameId;
}

/** Make a location the answer of the round being played. */
async function setAnswer(gameId: string, locationId: number): Promise<void> {
  await admin.query(
    `update app.game_rounds set location_id = $2 where game_id = $1 and guessed_at is null`,
    [gameId, locationId],
  );
}

/** Put every location back as it was seeded. */
async function restorePool(): Promise<void> {
  await admin.query(`update app.locations set suburb_id = app.suburb_at(lat, lng), status = 'verified'`);
  await admin.query('select app.refresh_map_counts()');
}

/** Run `fn` with only `count` of the locations on Waiheke in a suburb. */
async function withWaihekeSuburbs(count: number, fn: () => Promise<void>): Promise<void> {
  await admin.query(
    `update app.locations set suburb_id = null
     where id in (select l.id from app.locations l
                  join app.map_locations ml on ml.location_id = l.id
                  join app.maps m on m.id = ml.map_id
                  where m.slug = 'waiheke' and l.suburb_id is not null
                  order by l.id offset $1)`,
    [count],
  );
  try {
    await fn();
  } finally {
    await restorePool();
  }
}

// Suburb Streak -----------------------------------------------------------------------------------

test('a right suburb extends the streak and deals a new round; a wrong one ends the game', async () => {
  const handle = await rpc<Handle>(u, 'start_streak', { p_map_slug: 'central' });
  expect(handle).toEqual({
    game_id: expect.any(String),
    map: expect.objectContaining({ slug: 'central' }),
    settings: { movement: 'move', time_limit_s: null, rounds: 0 },
    mode: 'streak',
    challenge_slug: null,
    status: 'active',
  });
  const gameId = handle.game_id;

  const first = await getRound(u, gameId);
  expect(first).toMatchObject({ round_no: 1, total_rounds: 0, deadline: null, total_score: 0 });
  const at = positionOf(first.target.pano_id);
  const right = await guess(u, gameId, 1, at);
  expect(right).toEqual({
    round_no: 1,
    correct: true,
    actual: at,
    guess: at,
    actual_suburb: { id: expect.any(String), name: expect.any(String), paths: expect.any(Array) },
    guess_suburb: { id: right.actual_suburb.id, name: right.actual_suburb.name },
    streak: 1,
    finished: false,
    best_streak: 0, // rises when the game ends
  });
  expect(right.actual_suburb.paths.length).toBeGreaterThan(0);
  for (const ring of right.actual_suburb.paths) {
    expect(ring.length).toBeGreaterThanOrEqual(4);
    expect(ring.at(-1)).toEqual(ring[0]);
    expect(Object.keys(ring[0]).sort()).toEqual(['lat', 'lng']);
    for (const { lat, lng } of ring) expect(haversineM({ lat, lng }, at)).toBeLessThan(20_000);
  }

  const second = await getRound(u, gameId);
  expect(second).toMatchObject({ round_no: 2, total_rounds: 0 });
  expect(second.target.pano_id).not.toBe(first.target.pano_id);
  const wrong = await guess(u, gameId, 2, ONEROA);
  expect(wrong).toMatchObject({
    round_no: 2,
    correct: false,
    actual: positionOf(second.target.pano_id),
    guess: ONEROA,
    guess_suburb: { name: 'Oneroa' },
    streak: 1,
    finished: true,
    best_streak: 1,
  });
  expect(wrong.actual_suburb.name).not.toBe('Oneroa');

  const s = await summaryOf(u, gameId);
  expect(s).toMatchObject({ mode: 'streak', streak: 1, xp_gained: 25, total_score: 0 });
  expect(s.new_badges.map((b) => b.slug)).toEqual(['first_game']);
  expect(s.rounds).toEqual([
    {
      round_no: 1,
      actual: at,
      guess: at,
      distance_m: 0,
      score: 0,
      total_score: 0,
      finished: false,
    },
    {
      round_no: 2,
      actual: wrong.actual,
      guess: ONEROA,
      distance_m: expect.closeTo(haversineM(wrong.actual, ONEROA), 3),
      score: 0,
      total_score: 0,
      finished: true,
    },
  ]);
  expect(await profileOf(u)).toMatchObject({
    xp: 25,
    best_streak: 1,
    games_played: 1,
    best_score: 0,
  });
  expect(await rpcError(u, 'submit_streak_guess', guessArgs(gameId, 2, at))).toBe('game_finished');
});

test('a pin anywhere inside the same suburb is correct even 1 km from the answer', async () => {
  const { rows } = await admin.query<LatLng & { id: number }>(
    `select a.id::int, b.lat, b.lng
     from app.locations a
     join app.locations b on b.suburb_id = a.suburb_id
       and app.haversine_m(a.lat, a.lng, b.lat, b.lng) > 1000
     order by a.id, b.id limit 1`,
  );
  const [{ id, lat, lng }] = rows;
  const gameId = await startStreak(u);
  await setAnswer(gameId, id);
  const answer = await answerOf(u, gameId);
  expect(haversineM(answer, { lat, lng })).toBeGreaterThan(1000);
  expect(await guess(u, gameId, 1, { lat, lng })).toMatchObject({ correct: true, streak: 1 });
});

test('a pin in the harbour within 150 m of the suburb counts as that suburb', async () => {
  const { rows } = await admin.query<{ id: number }>(
    `select l.id::int from app.locations l join app.suburbs s on s.id = l.suburb_id
     where s.name = 'Takapuna' limit 1`,
  );
  const gameId = await startStreak(u);
  await setAnswer(gameId, rows[0].id);
  await getRound(u, gameId);
  expect(await guess(u, gameId, 1, TAKAPUNA_SEA)).toMatchObject({
    correct: true,
    actual_suburb: { name: 'Takapuna' },
    guess_suburb: { name: 'Takapuna' },
    streak: 1,
  });
});

test('a pin in the middle of the Gulf is wrong with guess_suburb null', async () => {
  const gameId = await startStreak(u);
  await getRound(u, gameId);
  expect(await guess(u, gameId, 1, GULF)).toMatchObject({
    correct: false,
    guess: GULF,
    guess_suburb: null,
    streak: 0,
    finished: true,
    best_streak: 0,
  });
  expect(await summaryOf(u, gameId)).toMatchObject({ streak: 0, xp_gained: 0 });
});

test('ten right answers award streak_10 when the game ends', async () => {
  const nine = await summaryOf(u, await playStreak(u, 9));
  expect(nine).toMatchObject({ streak: 9, xp_gained: 225 });
  expect(nine.new_badges.map((b) => b.slug)).toEqual(['first_game']);
  const ten = await summaryOf(u, await playStreak(u, 10));
  expect(ten).toMatchObject({ streak: 10, xp_gained: 250 });
  expect(ten.new_badges.map((b) => b.slug)).toEqual(['streak_10']);
});

test('best_streak never goes down', async () => {
  await playStreak(u, 2);
  expect((await profileOf(u)).best_streak).toBe(2);
  await playStreak(u, 1);
  expect((await profileOf(u)).best_streak).toBe(2);
  await playStreak(u, 3);
  expect((await profileOf(u)).best_streak).toBe(3);
});

test('submit_guess on a streak game and submit_streak_guess on a classic game fail with invalid_settings', async () => {
  const streak = await startStreak(u);
  const at = await answerOf(u, streak);
  for (const pin of [at, { lat: null, lng: null }])
    expect(
      await rpcError(u, 'submit_guess', {
        p_game_id: streak,
        p_round_no: 1,
        p_lat: pin.lat,
        p_lng: pin.lng,
      }),
    ).toBe('invalid_settings');
  expect(await guess(u, streak, 1, at)).toMatchObject({ round_no: 1, correct: true });

  const classic = await startClassic(u);
  const args = guessArgs(classic, 1, await answerOf(u, classic));
  expect(await rpcError(u, 'submit_streak_guess', args)).toBe('invalid_settings');
  expect(await getRound(u, classic)).toMatchObject({ round_no: 1 });
});

test('a null or out-of-range pin fails with invalid_guess and does not end the streak', async () => {
  const gameId = await startStreak(u);
  const at = await answerOf(u, gameId);
  for (const [p_lat, p_lng] of [
    [null, null],
    [at.lat, null],
    [null, at.lng],
    [-38.13, at.lng],
    [at.lat, 176.21],
    [NaN, at.lng],
  ])
    expect(
      await rpcError(u, 'submit_streak_guess', { p_game_id: gameId, p_round_no: 1, p_lat, p_lng }),
    ).toBe('invalid_guess');
  expect(await guess(u, gameId, 1, at)).toMatchObject({ round_no: 1, correct: true, streak: 1 });
});

test('streak games stay off the leaderboard', async () => {
  await playStreak(u, 1);
  const board = await rpc<{ entries: { player_id: string }[]; me: unknown }>(u, 'leaderboard', {
    p_map_slug: 'central',
    p_movement: 'move',
    p_period: 'all',
  });
  expect(board.entries.filter((e) => e.player_id === u)).toEqual([]);
  expect(board.me).toBeNull();
});

test("another player's streak fails with unknown_game", async () => {
  const gameId = await startStreak(u);
  const args = guessArgs(gameId, 1, await answerOf(u, gameId));
  expect(await rpcError(await newUser(), 'submit_streak_guess', args)).toBe('unknown_game');
});

test('start_streak refuses an unknown map and one with no location in a suburb', async () => {
  expect(await rpcError(u, 'start_streak', { p_map_slug: 'nowhere' })).toBe('unknown_map');
  await withWaihekeSuburbs(0, async () => {
    expect(await rpcError(u, 'start_streak', { p_map_slug: 'waiheke' })).toBe('no_locations');
  });
});

test('the same guess sent twice at once counts once and leaves the next round alone', async () => {
  const gameId = await startStreak(u);
  const at = await answerOf(u, gameId);
  const results = await overlap('select from app.games where id = $1 for update', [gameId], [
    () => guess(u, gameId, 1, at),
    () => guess(u, gameId, 1, at),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const rejected = results.find((r) => r.status === 'rejected')!;
  expect((rejected.reason as Error).message).toBe('wrong_round');
  const next = await answerOf(u, gameId);
  expect(await guess(u, gameId, 2, next)).toMatchObject({ round_no: 2, correct: true, streak: 2 });
});

test('a streak deals only locations in a suburb, none twice, and ends when they run out', async () => {
  await withWaihekeSuburbs(3, async () => {
    const gameId = await startStreak(u, 'waiheke');
    const answers: LatLng[] = [];
    for (let n = 1; n <= 3; n += 1) {
      answers.push(await answerOf(u, gameId));
      expect(await guess(u, gameId, n, answers[n - 1])).toMatchObject({
        round_no: n,
        correct: true,
        streak: n,
        finished: n === 3,
      });
    }
    expect(new Set(answers.map((at) => `${at.lat},${at.lng}`)).size).toBe(3);
    expect(await summaryOf(u, gameId)).toMatchObject({ streak: 3, xp_gained: 75 });
  });
});

test('a bad location in a streak is swapped for another one in a suburb', async () => {
  await withWaihekeSuburbs(2, async () => {
    const gameId = await startStreak(u, 'waiheke');
    const bad = await answerOf(u, gameId);
    await rpc(u, 'report_bad_location', { p_game_id: gameId, p_round_no: 1 });
    const at = await answerOf(u, gameId);
    expect(at).not.toEqual(bad);
    expect(await guess(u, gameId, 1, at)).toMatchObject({ round_no: 1, correct: true, actual: at });
  });
});

test('the fourth bad location in a streak fails with rate_limited and changes nothing', async () => {
  await withWaihekeSuburbs(10, async () => {
    const gameId = await startStreak(u, 'waiheke');
    const report = (p_round_no: number) => ({ p_game_id: gameId, p_round_no });
    await rpc(u, 'report_bad_location', report(1));
    await rpc(u, 'report_bad_location', report(1));
    await guess(u, gameId, 1, await answerOf(u, gameId));
    await rpc(u, 'report_bad_location', report(2)); // the limit is for the game, not the round

    const round = await getRound(u, gameId);
    expect(await rpcError(u, 'report_bad_location', report(2))).toBe('rate_limited');
    expect(await getRound(u, gameId)).toEqual({ ...round, server_now: expect.any(String) });
    const { rows } = await admin.query<{ status: string }>(
      'select status from app.locations where pano_id = $1',
      [round.target.pano_id],
    );
    expect(rows).toEqual([{ status: 'verified' }]);

    // The streak can still be played.
    const at = positionOf(round.target.pano_id);
    expect(await guess(u, gameId, 2, at)).toMatchObject({ round_no: 2, correct: true, streak: 2 });
  });
});

test('every kind of game allows three bad locations', async () => {
  const daily = await rpc<{ slug: string }>(u, 'get_daily');
  const link = await rpc<{ slug: string }>(u, 'create_challenge', {
    p_map_slug: 'central',
    p_settings: { movement: 'move', time_limit_s: null, rounds: 5 },
  });
  const startOn = async (uid: string, slug: string) =>
    (
      await rpc<Handle>(uid, 'start_game', {
        p_map_slug: 'central',
        p_settings: {},
        p_challenge_slug: slug,
      })
    ).game_id;
  try {
    for (const begin of [
      (uid: string) => startClassic(uid),
      (uid: string) => startOn(uid, daily.slug),
      (uid: string) => startOn(uid, link.slug),
    ]) {
      const uid = await newUser();
      const gameId = await begin(uid);
      for (let n = 1; n <= 3; n += 1) await report(uid, gameId);
      const args = { p_game_id: gameId, p_round_no: 1 };
      expect(await rpcError(uid, 'report_bad_location', args)).toBe('rate_limited');
    }
  } finally {
    await restorePool();
  }
});

test('a location rejected since it was dealt can be swapped whatever the limit', async () => {
  try {
    const gameId = await startStreak(u);
    for (let n = 1; n <= 3; n += 1) await report(u, gameId);
    const { target } = await getRound(u, gameId);
    await admin.query(
      `update app.locations set status = 'rejected', pano_id = null where pano_id = $1`,
      [target.pano_id],
    );
    const swapped = await report(u, gameId);
    expect(swapped.target.pano_id).toMatch(/^mock-/);
    expect(await guess(u, gameId, 1, positionOf(swapped.target.pano_id))).toMatchObject({
      correct: true,
    });
  } finally {
    await admin.query(
      `update app.locations set pano_id = format('mock-%s,%s', round(lat::numeric, 6), round(lng::numeric, 6))
       where pano_id is null`,
    );
    await restorePool();
  }
});

test('one player can make ten locations stale in a day, and no more by keeping games for later', async () => {
  const stale = async () =>
    (
      await admin.query<{ n: number }>(
        `select count(*)::int as n from app.locations where status = 'stale'`,
      )
    ).rows[0].n;
  /** Report the first round three times in each of `games` games. */
  const reportAll = async (uid: string, games: string[]) => {
    for (const gameId of games)
      for (let n = 1; n <= 3; n += 1) {
        const before = (await getRound(uid, gameId)).target.pano_id;
        expect((await report(uid, gameId)).target.pano_id).not.toBe(before); // always swapped
      }
  };
  try {
    const games: string[] = [];
    for (let n = 1; n <= 5; n += 1) games.push(await startClassic(u, 'auckland'));
    await reportAll(u, games.slice(0, 4));
    expect(await stale()).toBe(10);

    await admin.query(
      `update app.games set created_at = now() - interval '25 hours' where player_id = $1`,
      [u],
    );
    await reportAll(u, games.slice(4));
    expect(await stale()).toBe(10);

    await report(u, await startClassic(u, 'auckland'));
    expect(await stale()).toBe(11);
  } finally {
    await restorePool();
  }
});

test('a guess from a tab left on an earlier round does not end the streak', async () => {
  const gameId = await startStreak(u);
  const first = await answerOf(u, gameId);
  expect(await guess(u, gameId, 1, first)).toMatchObject({ correct: true, streak: 1 });
  const second = await answerOf(u, gameId); // the other tab has gone on to round 2

  expect(await rpcError(u, 'submit_streak_guess', guessArgs(gameId, 1, first))).toBe('wrong_round');
  expect(await guess(u, gameId, 2, second)).toMatchObject({ round_no: 2, correct: true, streak: 2 });
});

test('every suburb outline is a list of closed rings with a few hundred points at most', async () => {
  const { rows } = await admin.query<{ name: string; paths: LatLng[][]; rings: number }>(
    `select s.name, app.suburb_paths(s.geom) as paths, extensions.ST_NRings(s.geom) as rings
     from app.suburbs s`,
  );
  expect(rows).toHaveLength(284);
  for (const { name, paths, rings } of rows) {
    expect(paths, name).toHaveLength(rings);
    for (const ring of paths) {
      expect(ring.length, name).toBeGreaterThanOrEqual(4);
      expect(ring.at(-1), name).toEqual(ring[0]);
    }
    expect(paths.flat().length, name).toBeLessThan(700);
  }
});

// The guest purge ---------------------------------------------------------------------------------

/** Make a player last seen `days` ago. */
async function lastSeen(uid: string, days: number): Promise<void> {
  await admin.query(
    `update app.profiles set last_seen_at = now() - make_interval(days => $2) where id = $1`,
    [uid, days],
  );
}

/** Run the purge. Returns how many it deleted, and which of `uids` still have a user and profile. */
async function purge(uids: string[]): Promise<{ deleted: number; left: string[] }> {
  const purged = await admin.query<{ deleted: number }>(
    'select app.purge_idle_guests() as deleted',
  );
  const { rows } = await admin.query<{ id: string }>(
    `select u.id from auth.users u join app.profiles p on p.id = u.id where u.id = any ($1)`,
    [uids],
  );
  const left = new Set(rows.map((r) => r.id));
  return { deleted: purged.rows[0].deleted, left: uids.filter((uid) => left.has(uid)) };
}

test('purge_idle_guests deletes an idle guest with no finished game and keeps the rest', async () => {
  const [idle, finisher, active, linked] = [
    await newUser(),
    await newUser(),
    await newUser(),
    await newUser(),
  ];
  await playStreak(finisher, 0);
  await admin.query('update auth.users set is_anonymous = false where id = $1', [linked]);
  for (const uid of [idle, finisher, linked]) await lastSeen(uid, 91);
  await lastSeen(active, 89);

  const all = [idle, finisher, active, linked];
  expect(await purge(all)).toEqual({ deleted: 1, left: [finisher, active, linked] });
  expect((await admin.query('select from app.profiles where id = $1', [idle])).rowCount).toBe(0);
  expect(await purge(all)).toEqual({ deleted: 0, left: [finisher, active, linked] });
});

test('purge_idle_guests takes an unfinished game with its player', async () => {
  const gameId = await startStreak(u);
  await lastSeen(u, 91);
  // A game started in the last 90 days keeps its player.
  expect(await purge([u])).toEqual({ deleted: 0, left: [u] });
  await admin.query(`update app.games set created_at = now() - interval '91 days' where id = $1`, [
    gameId,
  ]);
  expect(await purge([u])).toEqual({ deleted: 1, left: [] });
  expect((await admin.query('select from app.games where id = $1', [gameId])).rowCount).toBe(0);
});

test('purge_idle_guests never deletes an admin', async () => {
  const owner = await newUser();
  await admin.query('update app.profiles set is_admin = true where id = $1', [owner]);
  await lastSeen(owner, 400);
  expect(await purge([owner])).toEqual({ deleted: 0, left: [owner] });
});

test('the purge runs every day at 15:00 UTC', async () => {
  const { rows } = await admin.query(
    `select schedule, command, active from cron.job where jobname = 'purge-idle-guests'`,
  );
  expect(rows).toEqual([
    { schedule: '0 15 * * *', command: 'select app.purge_idle_guests()', active: true },
  ]);
});
