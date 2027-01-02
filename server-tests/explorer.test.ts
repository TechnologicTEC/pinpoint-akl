import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { LatLng } from '../src/lib/types';
import { loadSuburbs, makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, rpc, rpcError } from './helpers';
import {
  afterRestart,
  guess,
  joinAll,
  makeLobby,
  nextRound,
  offset,
  playRound,
  startMatch,
} from './party';

type Place = LatLng & { id: string; suburb_id: string | null; suburb_name: string | null };
type Progress = {
  suburbs: { suburb_id: string; best_score: number }[];
  available: string[];
};
type Medals = { gold: number; silver: number; bronze: number };

const GOLD = 4900;
const SILVER = 4400;
const BRONZE = 3000;
const TOO_LOW = 1000; // for a medal

let u: string;
let scaleM: number; // of the `central` map
let here: Place; // in one suburb
let alsoHere: Place; // elsewhere in the same suburb
let there: Place; // in a second suburb
let beyond: Place; // in a third
let atSea: Place; // in no suburb

beforeAll(async () => {
  const adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
  await resetPool();
  await seedPool(adminUid);
  const map = await admin.query<{ scale_m: number }>(
    `select scale_m from app.maps where slug = 'central'`,
  );
  scaleM = map.rows[0].scale_m;

  const { rows } = await admin.query<Place>(
    `select l.id, l.lat, l.lng, l.suburb_id, s.name as suburb_name
     from app.map_locations ml
     join app.maps m on m.id = ml.map_id and m.slug = 'central'
     join app.locations l on l.id = ml.location_id
     left join app.suburbs s on s.id = l.suburb_id
     order by l.id`,
  );
  const onLand = rows.filter((place) => place.suburb_id !== null);
  const isTwin = (a: Place, b: Place) => a !== b && a.suburb_id === b.suburb_id;
  here = onLand.find((place) => onLand.some((other) => isTwin(place, other)))!;
  alsoHere = onLand.find((place) => isTwin(here, place))!;
  there = onLand.find((place) => place.suburb_id !== here.suburb_id)!;
  beyond = onLand.find((place) => ![here.suburb_id, there.suburb_id].includes(place.suburb_id))!;
  atSea = rows.find((place) => place.suburb_id === null)!;
});
beforeEach(async () => {
  u = await newUser();
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const submit = (uid: string, gameId: string, roundNo: number, pin: LatLng | null) =>
  rpc<{ score: number }>(uid, 'submit_guess', {
    p_game_id: gameId,
    p_round_no: roundNo,
    p_lat: pin?.lat ?? null,
    p_lng: pin?.lng ?? null,
  });
const progressOf = (uid: string) => rpc<Progress>(uid, 'explorer_progress');
const bestsOf = async (uid: string) => (await progressOf(uid)).suburbs;
const allBestsOf = (uids: string[]) => Promise.all(uids.map(bestsOf));
const medalsOf = async (uid: string, viewer = uid) =>
  (await rpc<{ medals: Medals }>(viewer, 'get_profile', { p_id: uid })).medals;
const summaryMedals = async (uid: string, gameId: string) =>
  (await rpc<{ medals: unknown }>(uid, 'get_summary', { p_game_id: gameId })).medals;

/** A pin north of `place` that scores `points` on `central`, or a point or so to either side. */
const pinFor = (place: LatLng, points: number) =>
  offset(place, 15 - (Math.log(points / 5000) * scaleM) / 10);

/** Start a classic game on `central` whose rounds are at these places. */
async function startAt(uid: string, places: Place[]): Promise<string> {
  const { game_id } = await rpc<{ game_id: string }>(uid, 'start_game', {
    p_map_slug: 'central',
    p_settings: { movement: 'move', time_limit_s: null, rounds: places.length },
  });
  await moveRounds(game_id, places);
  return game_id;
}

/** Put the rounds of a solo game at these places. */
async function moveRounds(gameId: string, places: Place[]): Promise<void> {
  for (const [i, place] of places.entries())
    await admin.query(
      'update app.game_rounds set location_id = $3 where game_id = $1 and round_no = $2',
      [gameId, i + 1, place.id],
    );
}

/** Play a whole classic game: each round at a place, for about so many points or null for no guess. */
async function play(
  uid: string,
  rounds: [Place, number | null][],
): Promise<{ gameId: string; scores: number[] }> {
  const gameId = await startAt(
    uid,
    rounds.map(([place]) => place),
  );
  const scores: number[] = [];
  for (const [i, [place, points]] of rounds.entries()) {
    const pin = points === null ? null : pinFor(place, points);
    scores.push((await submit(uid, gameId, i + 1, pin)).score);
  }
  return { gameId, scores };
}

/** Put the round being played in a match at this place. */
async function moveMatchRound(matchId: string, place: Place): Promise<void> {
  await admin.query(
    `update app.match_rounds r set location_id = $2
     from app.matches m where m.id = $1 and r.match_id = m.id and r.round_no = m.round_no`,
    [matchId, place.id],
  );
}

/** A Live Classic match of these players on `central`, with its first round at `place`. */
async function beginAt(players: string[], place: Place) {
  const { lobby } = await makeLobby(players[0]);
  await joinAll(lobby.code, players.slice(1));
  const state = await startMatch(players[0], lobby.id);
  await moveMatchRound(state.match!.match_id, place);
  return state;
}

/** Every suburb best that is stored, in a fixed order. */
async function allProgress(): Promise<unknown[]> {
  const { rows } = await admin.query(
    'select * from app.explorer_progress order by player_id, suburb_id',
  );
  return rows;
}

// Recording ---------------------------------------------------------------------------------------

test.each([
  [0, null],
  [2499, null],
  [2500, 'bronze'],
  [3999, 'bronze'],
  [4000, 'silver'],
  [4749, 'silver'],
  [4750, 'gold'],
  [5000, 'gold'],
])('a score of %i is worth %s', async (score, medal) => {
  const { rows } = await admin.query('select app.medal_for($1) as medal', [score]);
  expect(rows).toEqual([{ medal }]);
});

test('a solo round records its score for the suburb of the place, whatever suburb the pin is in', async () => {
  const pin = pinFor(here, BRONZE);
  const { rows } = await admin.query<{ suburb_id: string | null }>(
    'select app.suburb_at($1, $2) as suburb_id',
    [pin.lat, pin.lng],
  );
  expect(rows[0].suburb_id).not.toBe(here.suburb_id);

  const gameId = await startAt(u, [here, there]);
  const { score } = await submit(u, gameId, 1, pin);
  expect(score).toBeGreaterThan(0);
  // The round counts at once, before the game is finished.
  expect(await bestsOf(u)).toEqual([{ suburb_id: here.suburb_id, best_score: score }]);
});

test('only a better score replaces the best, and no guess records nothing', async () => {
  const best = async () => (await bestsOf(u)).map((suburb) => suburb.best_score);
  await play(u, [[here, null]]);
  expect(await best()).toEqual([]);
  const { scores: low } = await play(u, [[here, TOO_LOW]]);
  expect(await best()).toEqual(low);
  const { scores: high } = await play(u, [[alsoHere, SILVER]]);
  expect(high[0]).toBeGreaterThan(low[0]);
  expect(await best()).toEqual(high);
  await play(u, [
    [here, BRONZE],
    [here, null],
  ]);
  expect(await best()).toEqual(high);
});

test('a daily and a challenge record too; a streak does not', async () => {
  const startChallenge = async (slug: string) =>
    (
      await rpc<{ game_id: string }>(u, 'start_game', {
        p_map_slug: null,
        p_settings: null,
        p_challenge_slug: slug,
      })
    ).game_id;
  const daily = await startChallenge((await rpc<{ slug: string }>(u, 'get_daily')).slug);
  await moveRounds(daily, [here]);
  await submit(u, daily, 1, here);
  const { slug } = await rpc<{ slug: string }>(await newUser(), 'create_challenge', {
    p_map_slug: 'central',
    p_settings: { movement: 'move', time_limit_s: null, rounds: 5 },
  });
  const challenge = await startChallenge(slug);
  await moveRounds(challenge, [there]);
  await submit(u, challenge, 1, there);
  const both = await bestsOf(u);
  expect(both).toHaveLength(2);
  expect(both).toEqual(
    expect.arrayContaining([
      { suburb_id: here.suburb_id, best_score: 5000 },
      { suburb_id: there.suburb_id, best_score: 5000 },
    ]),
  );

  const { game_id } = await rpc<{ game_id: string }>(u, 'start_streak', { p_map_slug: 'central' });
  await moveRounds(game_id, [beyond]);
  await rpc(u, 'get_round', { p_game_id: game_id });
  const named = { p_game_id: game_id, p_round_no: 1, p_lat: beyond.lat, p_lng: beyond.lng };
  expect(await rpc(u, 'submit_streak_guess', named)).toMatchObject({ correct: true });
  expect(await bestsOf(u)).toEqual(both);
});

test('a party round records for everyone who guessed, once it resolves, and not for a guess a restart threw away', async () => {
  const [host, guesser, leaver, idler] = [u, await newUser(), await newUser(), await newUser()];
  const state = await beginAt([host, guesser, leaver, idler], here);
  const matchId = state.match!.match_id;
  await guess(host, state, here);
  await rpc(guesser, 'match_report_bad', { p_match_id: matchId, p_round_no: 1 });
  await afterRestart(matchId);

  await moveMatchRound(matchId, there);
  await guess(leaver, state, there);
  await rpc(leaver, 'leave_lobby', { p_lobby_id: state.lobby.id });
  await guess(host, state, pinFor(there, BRONZE));
  expect(await allBestsOf([host, guesser, leaver, idler])).toEqual([[], [], [], []]);

  const { match } = await playRound(state, { [guesser]: pinFor(there, SILVER), [idler]: null });
  const scoreOf = (uid: string) =>
    match!.result!.guesses.find((entry) => entry.player_id === uid)!.score;
  const best = (score: number) => [{ suburb_id: there.suburb_id, best_score: score }];
  expect(await allBestsOf([host, guesser, leaver, idler])).toEqual([
    best(scoreOf(host)),
    best(scoreOf(guesser)),
    best(5000),
    [],
  ]);
});

test.each([0, 1])(
  'a round that resolves as two accounts are deleted together records for those who stay (%i)',
  async (idle) => {
    const gone = [await newUser(), await newUser()]; // deleted in this order
    const staying = [u, await newUser()];
    const state = await beginAt([...staying, ...gone], here);
    for (const uid of [...staying, gone[1 - idle]]) await guess(uid, state, here);
    await admin.query('delete from auth.users where id = any ($1)', [gone]);
    const best = [{ suburb_id: here.suburb_id, best_score: 5000 }];
    expect(await allBestsOf(staying)).toEqual([best, best]);
    const { rowCount } = await admin.query(
      'select from app.explorer_progress where player_id = any ($1)',
      [gone],
    );
    expect(rowCount).toBe(0);
  },
);

test('a location in no suburb records nothing', async () => {
  const { gameId, scores } = await play(u, [[atSea, 5000]]);
  expect(scores).toEqual([5000]);
  expect(await bestsOf(u)).toEqual([]);
  expect(await summaryMedals(u, gameId)).toEqual([]);
});

test('a round on a community map records nothing and earns no medal', async () => {
  const { gameId } = await play(u, [[here, GOLD]]);
  await admin.query('delete from app.explorer_progress where player_id = $1', [u]);
  const { rows } = await admin.query<{ id: number }>(
    `insert into app.maps (slug, name, description, kind, south, west, north, east, scale_m)
     select 'explorer-test', 'Explorer test', '', 'community', south, west, north, east, scale_m
     from app.maps where slug = 'central'
     returning id`,
  );
  await admin.query('update app.games set map_id = $2 where id = $1', [gameId, rows[0].id]);

  await admin.query('select app.record_round($1, $2, $3, $4)', [u, here.id, rows[0].id, 5000]);
  await admin.query('select app.backfill_explorer()');
  expect(await bestsOf(u)).toEqual([]);
  expect(await summaryMedals(u, gameId)).toEqual([]);
  await admin.query('delete from app.games where id = $1', [gameId]);
  await admin.query('delete from app.maps where id = $1', [rows[0].id]);
});

// What players see --------------------------------------------------------------------------------

test('the summary lists the best medal of each suburb in the game', async () => {
  const { gameId } = await play(u, [
    [here, BRONZE],
    [atSea, GOLD],
    [there, GOLD],
    [alsoHere, SILVER],
    [beyond, TOO_LOW],
  ]);
  const medals = [
    { suburb_name: here.suburb_name, medal: 'silver' },
    { suburb_name: there.suburb_name, medal: 'gold' },
  ];
  expect(await summaryMedals(u, gameId)).toEqual(medals);

  // A better game since then changes the player's best, not what this one earned.
  await play(u, [[here, GOLD]]);
  expect(await summaryMedals(u, gameId)).toEqual(medals);
});

test('explorer_progress returns the caller’s bests and the suburbs that can be played', async () => {
  const { scores } = await play(u, [
    [here, SILVER],
    [there, TOO_LOW],
  ]);
  await play(await newUser(), [[beyond, GOLD]]);
  const before = await progressOf(u);
  expect(before.suburbs).toHaveLength(2);
  expect(before.suburbs).toEqual(
    expect.arrayContaining([
      { suburb_id: here.suburb_id, best_score: scores[0] },
      { suburb_id: there.suburb_id, best_score: scores[1] },
    ]),
  );
  const { rows } = await admin.query<{ suburb_id: string }>(
    'select distinct suburb_id from app.locations where suburb_id is not null',
  );
  const suburbs = rows.map((row) => row.suburb_id).sort();
  expect([...before.available].sort()).toEqual(suburbs);

  // A suburb whose only verified place is one that a player added is not one to collect.
  await admin.query(
    `update app.locations set status = 'stale' where suburb_id = $1`,
    [beyond.suburb_id],
  );
  const added = await admin.query<{ id: string }>(
    `insert into app.locations (lat, lng, pano_id, suburb_id, source, status)
     values ($1, $2, 'mock-added', $3, 'community', 'verified') returning id`,
    [beyond.lat, beyond.lng, beyond.suburb_id],
  );
  try {
    const { available } = await progressOf(u);
    expect([...available].sort()).toEqual(suburbs.filter((id) => id !== beyond.suburb_id));
  } finally {
    await admin.query('delete from app.locations where id = $1', [added.rows[0].id]);
    await admin.query(
      `update app.locations set status = 'verified' where suburb_id = $1`,
      [beyond.suburb_id],
    );
  }
});

test('explorer_progress is for signed-in players', async () => {
  expect(await rpcError(null, 'explorer_progress')).toMatch(/permission denied/);
});

test('the profile counts medals, each suburb under its best only', async () => {
  expect(await medalsOf(u)).toEqual({ gold: 0, silver: 0, bronze: 0 });
  await play(u, [
    [here, SILVER],
    [alsoHere, GOLD],
    [there, BRONZE],
    [beyond, BRONZE],
  ]);
  const medals = { gold: 1, silver: 0, bronze: 2 };
  expect(await medalsOf(u)).toEqual(medals);
  expect(await medalsOf(u, await newUser())).toEqual(medals);
  await play(u, [[beyond, TOO_LOW]]);
  expect(await medalsOf(u)).toEqual(medals);
});

// Filling the table from earlier games --------------------------------------------------------------

test('backfill_explorer rebuilds the same rows from the games played', async () => {
  await admin.query('delete from app.games');
  await admin.query('delete from app.lobbies');
  await admin.query('delete from app.explorer_progress');

  const other = await newUser();
  await play(u, [
    [here, BRONZE],
    [alsoHere, SILVER],
    [atSea, GOLD],
    [there, null],
  ]);
  const unfinished = await startAt(u, [there, beyond]);
  await submit(u, unfinished, 1, pinFor(there, TOO_LOW));
  await play(other, [[here, GOLD]]);

  const state = await beginAt([u, other], beyond);
  const matchId = state.match!.match_id;
  await playRound(state, { [u]: pinFor(beyond, GOLD), [other]: pinFor(beyond, BRONZE) });
  const second = await nextRound(u, matchId);
  await moveMatchRound(matchId, there);
  await guess(other, second, there); // the round is still open, so this does not count yet

  const before = await allProgress();
  expect(before).toHaveLength(5);
  const backfill = async () =>
    (await admin.query<{ rows: number }>('select app.backfill_explorer() as rows')).rows[0].rows;
  expect(await backfill()).toBe(0); // nothing to add
  await admin.query('delete from app.explorer_progress');
  expect(await backfill()).toBe(5);
  expect(await allProgress()).toEqual(before);
});
