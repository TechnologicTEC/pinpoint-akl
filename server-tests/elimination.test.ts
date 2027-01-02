import { afterAll, beforeAll, expect, test } from 'vitest';
import { haversineM } from '../src/lib/geo';
import { scoreForDistance } from '../src/lib/scoring';
import type { LatLng } from '../src/lib/types';
import { loadSuburbs, makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, rpc, rpcError } from './helpers';
import {
  answerOf,
  guess,
  joinAll,
  makeLobby,
  nextRound,
  offset,
  playRound,
  S90,
  startMatch,
  type State,
  tick,
} from './party';

/** A location near the edge of its suburb, with pins at known distances from it. */
type Edge = {
  id: number;
  lat: number;
  lng: number;
  suburb_id: string;
  suburb: string;
  right500: LatLng;
  right1000: LatLng;
  wrong800: LatLng;
  wrong3000: LatLng;
};

let edge: Edge;

beforeAll(async () => {
  const adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
  await resetPool();
  await seedPool(adminUid);
  edge = await findEdge();
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

/** Find a location with pins 500 m and 1 km away in its suburb, and 800 m and 3 km away in others. */
async function findEdge(): Promise<Edge> {
  const { rows } = await admin.query<Edge>(
    `with towards as (
       select l.id, l.lat, l.lng, l.suburb_id, d.metres, pin.lat as pin_lat, pin.lng as pin_lng,
              app.suburb_at(pin.lat, pin.lng) as pin_suburb, b.bearing
       from app.locations l
       join app.map_locations ml on ml.location_id = l.id
       join app.maps m on m.id = ml.map_id and m.slug = 'central'
       cross join generate_series(0, 315, 45) as b (bearing)
       cross join (values (500), (800), (1000), (3000)) as d (metres)
       cross join lateral (
         select l.lat + d.metres / 111195.0 * cosd(b.bearing) as lat,
                l.lng + d.metres / 111195.0 * sind(b.bearing) / cosd(l.lat) as lng
       ) pin
       where l.suburb_id is not null
     )
     select r.id::int, r.lat, r.lng, r.suburb_id, s.name as suburb,
            jsonb_build_object('lat', near.pin_lat, 'lng', near.pin_lng) as "right500",
            jsonb_build_object('lat', r.pin_lat, 'lng', r.pin_lng) as "right1000",
            jsonb_build_object('lat', w.pin_lat, 'lng', w.pin_lng) as "wrong800",
            jsonb_build_object('lat', far.pin_lat, 'lng', far.pin_lng) as "wrong3000"
     from towards r
     join towards near on near.id = r.id and near.bearing = r.bearing and near.metres = 500
       and near.pin_suburb = r.suburb_id
     join towards w on w.id = r.id and w.metres = 800 and w.pin_suburb <> w.suburb_id
     join towards far on far.id = r.id and far.metres = 3000 and far.pin_suburb <> far.suburb_id
     join app.suburbs s on s.id = r.suburb_id
     where r.metres = 1000 and r.pin_suburb = r.suburb_id
     order by r.id, r.bearing, w.bearing, far.bearing
     limit 1`,
  );
  return rows[0];
}

const newUsers = async (count: number) => {
  const users: string[] = [];
  for (let i = 0; i < count; i += 1) users.push(await newUser());
  return users;
};
const leave = (uid: string, s: State) => rpc(uid, 'leave_lobby', { p_lobby_id: s.lobby.id });
const stateOf = (uid: string, s: State) =>
  rpc<State>(uid, 'get_lobby_state', { p_lobby_id: s.lobby.id });
const next = (uid: string, s: State) => nextRound(uid, s.match!.match_id);
const guessError = (uid: string, s: State) =>
  rpcError(uid, 'match_guess', {
    p_match_id: s.match!.match_id,
    p_round_no: s.match!.round_no,
    p_lat: answerOf(s).lat,
    p_lng: answerOf(s).lng,
  });

const playerOf = (s: State, uid: string) => s.match!.players.find((p) => p.player_id === uid)!;
const guessOf = (s: State, uid: string) =>
  s.match!.result!.guesses.find((g) => g.player_id === uid)!;
const stillIn = (s: State) => s.match!.players.filter((p) => p.in_match).map((p) => p.player_id);
const places = (s: State) => s.match!.players.map((p) => p.place);
const lives = (s: State) => s.match!.players.map((p) => p.lives);
/** Who the round whose result `s` shows eliminated. */
const knockedOut = (s: State) =>
  s.match!.result!.guesses.filter((g) => g.eliminated).map((g) => g.player_id);

/** A running match of these players, as its host, the first of them, sees it. */
async function begin(mode: string, players: string[]): Promise<State> {
  const { lobby } = await makeLobby(players[0], { mode, settings: { ...S90, time_limit_s: 60 } });
  await joinAll(lobby.code, players.slice(1));
  return startMatch(players[0], lobby.id);
}

/** Skip from the match's current round to round `roundNo`. */
async function skipTo(s: State, roundNo: number): Promise<State> {
  await admin.query(
    `update app.matches
     set round_no = $2, phase = 'results', phase_ends_at = now() - interval '1 second'
     where id = $1`,
    [s.match!.match_id, roundNo - 1],
  );
  return tick(s.lobby.host_id, s.match!.match_id);
}

/** Play the round that `s` shows with pins this many metres from the answer, in the order given. */
function playMetres(s: State, metres: Record<string, number | null>): Promise<State> {
  const pins = Object.entries(metres).map(([uid, m]): [string, LatLng | null] => [
    uid,
    m === null ? null : offset(answerOf(s), m),
  ]);
  return playRound(s, Object.fromEntries(pins));
}

/** Play the round that `s` shows with its answer moved to `edge`. */
async function playEdge(s: State, pins: Record<string, LatLng | null>): Promise<State> {
  await admin.query(
    'update app.match_rounds set location_id = $3 where match_id = $1 and round_no = $2',
    [s.match!.match_id, s.match!.round_no, edge.id],
  );
  return playRound(s, pins);
}

/** Give each of these players this many lives. */
async function setLives(s: State, byPlayer: Record<string, number>): Promise<void> {
  for (const [uid, count] of Object.entries(byPlayer))
    await admin.query(
      'update app.match_players set lives = $3 where match_id = $1 and player_id = $2',
      [s.match!.match_id, uid, count],
    );
}

// Last One Standing -------------------------------------------------------------------------------

test('needs 3 to 10 players', async () => {
  const [a, b, c, ...others] = await newUsers(11);
  const { lobby } = await makeLobby(a, { mode: 'last_standing' });
  await joinAll(lobby.code, [b]);
  expect(await rpcError(a, 'start_match', { p_lobby_id: lobby.id })).toBe('not_enough_players');
  await joinAll(lobby.code, [c]);
  const s = await startMatch(a, lobby.id);
  expect(s.match).toMatchObject({ mode: 'last_standing', total_rounds: null, teams: null });
  expect(lives(s)).toEqual([null, null, null]);

  const full = (await makeLobby(a, { mode: 'last_standing' })).lobby;
  await joinAll(full.code, [b, c, ...others.slice(0, 7)]);
  expect(await rpcError(others[7], 'join_lobby', { p_code: full.code })).toBe('lobby_full');
  expect(stillIn(await startMatch(a, full.id))).toHaveLength(10);
});

test('the lowest scorer is eliminated each round and the last player in wins', async () => {
  const [a, b, c, d] = await newUsers(4);
  const s = await begin('last_standing', [a, b, c, d]);
  const first = await playMetres(s, { [a]: 0, [b]: 500, [c]: 1000, [d]: 2000 });
  expect(first.match).toMatchObject({ phase: 'results', winners: null });
  expect(knockedOut(first)).toEqual([d]);
  expect(guessOf(first, d)).toMatchObject({
    correct: null,
    life_lost: null,
    lives_lost: null,
    damage: null,
  });
  expect(playerOf(first, d)).toMatchObject({
    in_match: false,
    left: false,
    eliminated_round: 1,
    place: null,
  });
  expect(stillIn(first)).toEqual([a, b, c]);

  const second = await playMetres(await next(a, s), { [a]: 1000, [b]: 0, [c]: 2000 });
  expect(knockedOut(second)).toEqual([c]);
  expect(second.match!.result!.guesses.map((g) => g.player_id)).toEqual([a, b, c]);
  const last = await playMetres(await next(a, s), { [a]: 0, [b]: 500 });
  // Who went out last is shown before who won.
  expect(last.match).toMatchObject({ phase: 'results', status: 'finished', winners: null });
  expect(knockedOut(last)).toEqual([b]);
  const done = await next(a, s);
  expect(knockedOut(done)).toEqual([b]);
  expect(done.match).toMatchObject({
    status: 'finished',
    phase: 'over',
    round_no: 3,
    winners: [a],
    winning_team: null,
    xp_gained: 200,
  });
  expect(places(done)).toEqual([1, 2, 3, 4]);
  expect(done.match!.players.map((p) => p.eliminated_round)).toEqual([null, 3, 2, 1]);
  expect((await stateOf(d, s)).match!.xp_gained).toBe(100);
});

test('an eliminated player cannot guess and is not awaited', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('last_standing', [a, b, c]);
  await playMetres(s, { [a]: 0, [b]: 500, [c]: 1000 });
  const second = await next(c, s); // they may still move the match on
  expect(await guessError(c, second)).toBe('not_in_match');
  expect(playerOf(second, c).in_match).toBe(false);
  await guess(a, second, answerOf(second));
  await guess(b, second, offset(answerOf(second), 500));
  const done = await next(a, s);
  expect(done.match!.result!.guesses.map((g) => g.player_id)).toEqual([a, b]);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a] });
});

test('no guess ranks below any guess', async () => {
  const [a, b, c, d] = await newUsers(4);
  const s = await begin('last_standing', [a, b, c, d]);
  await playMetres(s, { [a]: 500, [b]: 1000, [c]: 0, [d]: 2000 });
  const second = await next(a, s);
  // b's pin scores nothing either, and b is well behind c in total.
  const done = await playMetres(second, { [a]: 0, [b]: second.match!.map.scale_m, [c]: null });
  expect([guessOf(done, b).score, guessOf(done, c).score]).toEqual([0, 0]);
  expect(knockedOut(done)).toEqual([c]);
});

test('equal scores go against the later guess', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('last_standing', [a, b, c]);
  // Within 15 m every pin scores 5000, so c's being farther off does not matter.
  const done = await playMetres(s, { [a]: 0, [c]: 10, [b]: 0 });
  expect(done.match!.result!.guesses.map((g) => g.score)).toEqual([5000, 5000, 5000]);
  expect(knockedOut(done)).toEqual([b]);
});

test('with no guess from two players, the lower running total goes first', async () => {
  const [a, b, c, d] = await newUsers(4);
  const s = await begin('last_standing', [a, b, c, d]);
  await playMetres(s, { [a]: 0, [b]: 1000, [c]: 500, [d]: 2000 });
  const second = await playMetres(await next(a, s), { [a]: 0, [b]: null, [c]: null });
  expect(knockedOut(second)).toEqual([b]);
});

test('with no guess and equal totals, the later joiner goes first', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('last_standing', [a, b, c]);
  expect(knockedOut(await playMetres(s, { [a]: 0, [b]: null, [c]: null }))).toEqual([c]);
});

test('two are eliminated a round while more than six remain', async () => {
  const [a, b, c, d, e, f, g, h] = await newUsers(8);
  const s = await begin('last_standing', [a, b, c, d, e, f, g, h]);
  const first = await playMetres(s, {
    [h]: 3000,
    [a]: 0,
    [b]: 300,
    [c]: 600,
    [d]: 900,
    [e]: 1200,
    [f]: 1500,
    [g]: 2000,
  });
  expect(knockedOut(first)).toEqual([g, h]);
  expect(stillIn(first)).toHaveLength(6);

  const second = await playMetres(await next(a, s), {
    [a]: 0,
    [b]: 300,
    [c]: 600,
    [d]: 900,
    [e]: 1200,
    [f]: 1500,
  });
  expect(knockedOut(second)).toEqual([f]);
  expect(stillIn(second)).toEqual([a, b, c, d, e]);

  // Of the two who went in one round, the better pin takes the better place.
  for (const uid of [b, c, d, e]) await leave(uid, s);
  const done = await stateOf(a, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a] });
  expect(places(done)).toEqual([1, 5, 4, 3, 2, 6, 7, 8]);
});

test('two go out with seven players left and one with six', async () => {
  for (const [count, out] of [
    [7, 2],
    [6, 1],
  ]) {
    const players = await newUsers(count);
    const s = await begin('last_standing', players);
    const after = await playMetres(s, Object.fromEntries(players.map((uid, i) => [uid, i * 300])));
    expect(knockedOut(after)).toEqual(players.slice(-out));
    expect(stillIn(after)).toEqual(players.slice(0, -out));
  }
});

test('a player who leaves is eliminated at once and the round goes on', async () => {
  const [a, b, c, d] = await newUsers(4);
  const s = await begin('last_standing', [a, b, c, d]);
  await guess(a, s, answerOf(s));
  await guess(b, s, offset(answerOf(s), 1000));
  await leave(c, s);
  const going = await stateOf(a, s);
  expect(going.match).toMatchObject({ status: 'active', phase: 'guessing', round_no: 1 });
  expect(playerOf(going, c)).toMatchObject({ in_match: false, left: true, eliminated_round: 1 });

  // The round still eliminates the lowest scorer of the rest.
  const first = await guess(d, s, offset(answerOf(s), 500));
  expect(first.match!.phase).toBe('results');
  expect(knockedOut(first)).toEqual([b]);

  // One of the two left goes before the next round, and the other wins. c went before b did.
  await leave(d, s);
  const done = await stateOf(a, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a] });
  expect(places(done)).toEqual([1, 3, 4, 2]);
});

test('a player who leaves after being eliminated keeps their round and place', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('last_standing', [a, b, c]);
  await playMetres(s, { [a]: 0, [b]: 500, [c]: 1000 });
  const second = await next(a, s);
  await leave(c, s);
  await playMetres(second, { [a]: 500, [b]: 0 });
  const done = await next(a, s);
  expect(done.match!.winners).toEqual([b]);
  expect(playerOf(done, c)).toMatchObject({ left: true, eliminated_round: 1, place: 3 });
  expect(places(done)).toEqual([2, 1, 3]);
});

test('leaving while the last results show changes no place', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('last_standing', [a, b, c]);
  await playMetres(s, { [a]: 0, [b]: 500, [c]: 1000 });
  await playMetres(await next(a, s), { [a]: 0, [b]: 500 });
  await leave(a, s);
  const done = await next(b, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a] });
  expect(places(done)).toEqual([1, 2, 3]);
  expect(done.match!.players.map((p) => p.eliminated_round)).toEqual([null, 2, 1]);
});

test.each(['last_standing', 'survival'])(
  'a %s that everyone but one leaves before a guess has no winner',
  async (mode) => {
    const [a, b, c] = await newUsers(3);
    const s = await begin(mode, [a, b, c]);
    await leave(b, s);
    await leave(c, s);
    const done = await stateOf(a, s);
    expect(done.match).toMatchObject({ status: 'abandoned', winners: [], xp_gained: 0 });
    expect(places(done)).toEqual([null, null, null]);
  },
);

// Suburb Survival ---------------------------------------------------------------------------------

test('everyone starts on three lives and rounds only use locations with a suburb', async () => {
  const [a, b, c] = await newUsers(3);
  await admin.query(
    `update app.locations set suburb_id = null
     where id not in (select l.id from app.locations l
                      join app.map_locations ml on ml.location_id = l.id
                      join app.maps m on m.id = ml.map_id
                      where m.slug = 'central' and l.suburb_id is not null
                      order by l.id limit 4)`,
  );
  try {
    let s = await begin('survival', [a, b, c]);
    expect(s.match).toMatchObject({ mode: 'survival', total_rounds: null, teams: null });
    expect(lives(s)).toEqual([3, 3, 3]);
    for (let round = 1; round <= 4; round += 1) {
      const pin = answerOf(s);
      const done = await playRound(s, { [a]: pin, [b]: pin, [c]: pin });
      expect(done.match!.result!.actual_suburb).not.toBeNull();
      expect(lives(done)).toEqual([3, 3, 3]);
      s = await next(a, s);
    }
    // All four are used. The three are level on lives and points, so they share the win.
    expect(s.match).toMatchObject({ status: 'finished', round_no: 4, winners: [a, b, c] });
  } finally {
    await admin.query('update app.locations set suburb_id = app.suburb_at(lat, lng)');
  }
});

test('a pin in the right suburb keeps its lives, even 1 km from the answer; a wrong suburb or no guess costs one', async () => {
  expect(haversineM(edge, edge.right1000)).toBeCloseTo(1000, -1);
  expect(haversineM(edge, edge.wrong800)).toBeCloseTo(800, -1);
  const [a, b, c] = await newUsers(3);
  const s = await begin('survival', [a, b, c]);
  const done = await playEdge(s, { [a]: edge.right1000, [b]: edge.wrong800, [c]: null });
  expect(lives(done)).toEqual([3, 2, 2]);
  expect(done.match!.result!.guesses.map((g) => g.life_lost)).toEqual([false, true, true]);
  expect(done.match!.result!.guesses.map((g) => g.lives_lost)).toEqual([0, 1, 1]);
  expect(knockedOut(done)).toEqual([]);
  expect(stillIn(done)).toEqual([a, b, c]);
  expect(lives(await next(a, s))).toEqual([3, 2, 2]);
});

test('the result names the actual suburb with its outline, and marks each guess correct or not', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('survival', [a, b, c]);
  expect(JSON.stringify(s)).not.toContain('"paths"');
  const done = await playEdge(s, { [a]: edge, [b]: edge.wrong800, [c]: null });
  const { actual, actual_suburb } = done.match!.result!;
  expect(actual).toEqual({ lat: edge.lat, lng: edge.lng });
  expect(actual_suburb).toMatchObject({ id: edge.suburb_id, name: edge.suburb });
  expect(actual_suburb!.paths.length).toBeGreaterThan(0);
  for (const ring of actual_suburb!.paths) expect(ring.length).toBeGreaterThanOrEqual(4);
  expect(done.match!.result!.guesses.map((g) => g.correct)).toEqual([true, false, false]);
  // Scores are kept as in the other modes.
  const { scale_m } = done.match!.map;
  expect(guessOf(done, b).score).toBe(scoreForDistance(haversineM(edge, edge.wrong800), scale_m));
});

test('a player at 0 lives is eliminated; the last player in wins', async () => {
  const [a, b, c] = await newUsers(3);
  let s = await begin('survival', [a, b, c]);
  for (const left of [2, 1]) {
    const done = await playEdge(s, { [a]: edge, [b]: edge.wrong800, [c]: edge.wrong3000 });
    expect(lives(done)).toEqual([3, left, left]);
    s = await next(a, s);
  }
  const third = await playEdge(s, { [a]: edge, [b]: edge, [c]: edge.wrong3000 });
  expect(lives(third)).toEqual([3, 1, 0]);
  expect(knockedOut(third)).toEqual([c]);
  expect(playerOf(third, c)).toMatchObject({ in_match: false, eliminated_round: 3 });
  expect(third.match!.phase).toBe('results');

  const fourth = await next(a, s);
  expect(await guessError(c, fourth)).toBe('not_in_match');
  const last = await playEdge(fourth, { [a]: edge, [b]: null });
  expect(last.match).toMatchObject({ phase: 'results', status: 'finished', winners: null });
  expect(knockedOut(last)).toEqual([b]);
  const done = await next(a, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a], xp_gained: 200 });
  expect(lives(done)).toEqual([3, 0, 0]);
  expect(places(done)).toEqual([1, 2, 3]);
});

test('from round 6 the farthest pin among those still in also loses a life, so a wrong farthest pin loses two', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await skipTo(await begin('survival', [a, b, c]), 6);
  const sixth = await playEdge(s, { [a]: edge, [b]: edge.right1000, [c]: edge.wrong3000 });
  expect(lives(sixth)).toEqual([3, 3, 1]);
  expect(sixth.match!.result!.guesses.map((g) => g.lives_lost)).toEqual([0, 0, 2]);

  // A right pin can be the farthest too.
  const pins = { [a]: edge.wrong800, [b]: edge.right1000, [c]: edge.right500 };
  const seventh = await playEdge(await next(a, s), pins);
  expect(lives(seventh)).toEqual([2, 2, 1]);
  expect(seventh.match!.result!.guesses.map((g) => [g.correct, g.life_lost, g.lives_lost])).toEqual([
    [false, true, 1],
    [true, true, 1],
    [true, false, 0],
  ]);
});

test('a player on one life with a wrong farthest pin loses only that one', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await skipTo(await begin('survival', [a, b, c]), 6);
  await setLives(s, { [c]: 1 });
  const done = await playEdge(s, { [a]: edge, [b]: edge.right500, [c]: edge.wrong3000 });
  expect(lives(done)).toEqual([3, 3, 0]);
  expect(guessOf(done, c)).toMatchObject({ life_lost: true, lives_lost: 1, eliminated: true });
});

test('from round 6 no guess counts as the farthest, for everyone who made none', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await skipTo(await begin('survival', [a, b, c]), 6);
  const done = await playEdge(s, { [a]: edge.wrong3000, [b]: null, [c]: null });
  expect(lives(done)).toEqual([2, 1, 1]);
});

test('from round 6 the pin of a player who left is not the farthest', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await skipTo(await begin('survival', [a, b, c]), 6);
  await guess(c, s, offset(answerOf(s), 3000));
  await leave(c, s);
  const done = await playEdge(s, { [a]: edge, [b]: edge.right500 });
  expect(lives(done)).toEqual([3, 2, 3]);
  expect(guessOf(done, c)).toMatchObject({ life_lost: false, lives_lost: 0, eliminated: false });
});

test('before round 6 the farthest pin costs nothing', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await skipTo(await begin('survival', [a, b, c]), 5);
  const done = await playEdge(s, { [a]: edge, [b]: edge.right500, [c]: edge.right1000 });
  expect(done.match!.round_no).toBe(5);
  expect(lives(done)).toEqual([3, 3, 3]);
});

test('when a round would eliminate everyone left, the closest pin survives on one life and wins', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('survival', [a, b, c]);
  await setLives(s, { [a]: 1, [b]: 1, [c]: 1 });
  await playEdge(s, { [a]: null, [b]: edge.wrong800, [c]: edge.wrong3000 });
  const done = await next(a, s);
  expect(lives(done)).toEqual([0, 1, 0]);
  // The one spared keeps the life they had.
  expect(guessOf(done, b)).toMatchObject({
    correct: false,
    life_lost: false,
    lives_lost: 0,
    eliminated: false,
  });
  expect(done.match!.result!.guesses.map((g) => g.lives_lost)).toEqual([1, 0, 1]);
  expect(knockedOut(done)).toEqual([a, c]);
  expect(done.match).toMatchObject({ status: 'finished', winners: [b] });
  expect(places(done)).toEqual([3, 1, 2]);
});

test('one spared with more than one life at stake still loses those above the last', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await skipTo(await begin('survival', [a, b, c]), 6);
  await setLives(s, { [a]: 2, [b]: 2, [c]: 1 });
  const done = await playEdge(s, { [a]: null, [b]: null, [c]: null });
  expect(lives(done)).toEqual([1, 0, 0]);
  expect(done.match!.result!.guesses.map((g) => g.lives_lost)).toEqual([1, 2, 1]);
});

test('when nobody left has a pin in such a round, the highest total survives', async () => {
  const [a, b, c] = await newUsers(3);
  const s = await begin('survival', [a, b, c]);
  await playEdge(s, { [a]: edge.right1000, [b]: edge, [c]: edge.right500 });
  const second = await next(a, s);
  await setLives(s, { [a]: 1, [b]: 1, [c]: 1 });
  await playEdge(second, { [a]: null, [b]: null, [c]: null });
  const done = await next(a, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [b] });
  expect(places(done)).toEqual([3, 1, 2]);
});

// Clean-up ----------------------------------------------------------------------------------------

test('purge_old_lobbies removes lobbies idle for a day with their matches and keeps active ones', async () => {
  const [a, b, c, d, e] = await newUsers(5);
  const running = await begin('classic', [a, b]);
  await guess(a, running, answerOf(running));
  const open = await makeLobby(c);
  const active = await begin('classic', [d, e]);
  const ids = [running, open, active].map((s) => s.lobby.id);
  await admin.query(
    `update app.lobbies
     set created_at = now() - interval '3 days',
         updated_at = now() - make_interval(hours => case when id = $2 then 23 else 25 end)
     where id = any ($1)`,
    [ids, active.lobby.id],
  );

  const purge = async () => {
    const { rows } = await admin.query<{ purged: number }>(
      'select app.purge_old_lobbies() as purged',
    );
    return rows[0].purged;
  };
  expect(await purge()).toBe(2);
  const lobbies = await admin.query('select id from app.lobbies where id = any ($1)', [ids]);
  expect(lobbies.rows).toEqual([{ id: active.lobby.id }]);
  const matches = [running.match!.match_id, active.match!.match_id];
  const left = await admin.query(
    `select (select array_agg(id) from app.matches where id = any ($1)) as matches,
            (select array_agg(distinct match_id) from app.match_players
             where match_id = any ($1)) as players,
            (select array_agg(match_id) from app.match_rounds where match_id = any ($1)) as rounds,
            (select array_agg(match_id) from app.match_guesses where match_id = any ($1)) as guesses`,
    [matches],
  );
  const kept = [active.match!.match_id];
  expect(left.rows).toEqual([{ matches: kept, players: kept, rounds: kept, guesses: null }]);

  const gone = { p_lobby_id: running.lobby.id };
  expect(await rpcError(a, 'get_lobby_state', gone)).toBe('not_in_lobby');
  expect(await rpcError(a, 'join_lobby', { p_code: open.lobby.code })).toBe('unknown_lobby');
  expect((await stateOf(d, active)).match!.status).toBe('active');
  expect(await purge()).toBe(0);
});

test('the clean-up runs hourly', async () => {
  const { rows } = await admin.query(
    `select schedule, command, active from cron.job where jobname = 'purge-old-lobbies'`,
  );
  expect(rows).toEqual([
    { schedule: '30 * * * *', command: 'select app.purge_old_lobbies()', active: true },
  ]);
});
