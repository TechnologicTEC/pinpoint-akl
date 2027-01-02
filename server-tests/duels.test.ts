import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { haversineM } from '../src/lib/geo';
import { MAX_ROUND_SCORE, PERFECT_RADIUS_M, scoreForDistance } from '../src/lib/scoring';
import type { LatLng } from '../src/lib/types';
import { makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, rpc, rpcError } from './helpers';
import {
  afterRestart,
  answerOf,
  guess,
  joinAll,
  makeLobby,
  nextRound,
  offset,
  playLastRound,
  playRound,
  S90,
  startMatch,
  type State,
  tick,
} from './party';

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
afterAll(async () => {
  await resetPool();
  await closePools();
});

const leave = (uid: string, s: State) => rpc(uid, 'leave_lobby', { p_lobby_id: s.lobby.id });
const stateOf = (uid: string, s: State) =>
  rpc<State>(uid, 'get_lobby_state', { p_lobby_id: s.lobby.id });
const healths = (s: State) => s.match!.players.map((p) => p.health);
const damages = (s: State) => s.match!.result!.guesses.map((g) => g.damage);
const places = (s: State) => s.match!.players.map((p) => p.place);

/** A running match of these players, as its host, the first of them, sees it. */
async function begin(mode: string, players: string[], limit = 60): Promise<State> {
  const { lobby } = await makeLobby(players[0], { mode, settings: { ...S90, time_limit_s: limit } });
  await joinAll(lobby.code, players.slice(1));
  return startMatch(players[0], lobby.id);
}
const duel = (limit?: number) => begin('duel', [a, b], limit);
/** Players join the smaller team, or team 1, so a and c are team 1 and b is team 2. */
const teamDuel = (limit?: number) => begin('team_duel', [a, b, c], limit);

/** A pin that scores exactly `score` in the round that `s` shows. */
function pinFor(s: State, score: number): LatLng {
  const answer = answerOf(s);
  const scale = s.match!.map.scale_m;
  const metres = PERFECT_RADIUS_M + (scale / 10) * Math.log(MAX_ROUND_SCORE / score);
  const pin = offset(answer, metres);
  expect(scoreForDistance(haversineM(answer, pin), scale)).toBe(score);
  return pin;
}

/** Skip from the match's first round to round `roundNo`. */
async function skipTo(s: State, roundNo: number): Promise<State> {
  await admin.query(
    `update app.matches
     set round_no = $2, phase = 'results', phase_ends_at = now() - interval '1 second'
     where id = $1`,
    [s.match!.match_id, roundNo - 1],
  );
  return tick(s.lobby.host_id, s.match!.match_id);
}

/** Seconds, to the nearest, from the server's now to the deadline of the round being played. */
const secondsLeft = (s: State) =>
  Math.round((Date.parse(s.match!.deadline!) - Date.parse(s.server_now)) / 1000);

async function firstWin(uid: string): Promise<boolean> {
  const { rowCount } = await admin.query(
    `select from app.profile_badges where profile_id = $1 and badge_slug = 'first_win'`,
    [uid],
  );
  return rowCount === 1;
}

// Duel --------------------------------------------------------------------------------------------

test.each([
  [1, 1],
  [4, 1],
  [5, 1.5],
  [6, 2],
  [7, 2.5],
  [10, 4],
])('round %i has multiplier %f', async (roundNo, multiplier) => {
  const { rows } = await admin.query<{ multiplier: number }>(
    'select app.duel_multiplier($1)::float8 as multiplier',
    [roundNo],
  );
  expect(rows[0].multiplier).toBe(multiplier);
});

test('a duel needs exactly two players', async () => {
  const { lobby } = await makeLobby(a, { mode: 'duel' });
  const start = { p_lobby_id: lobby.id };
  expect(await rpcError(a, 'start_match', start)).toBe('not_enough_players');
  await joinAll(lobby.code, [b, c]);
  expect(await rpcError(a, 'start_match', start)).toBe('too_many_players');
  await rpc(c, 'leave_lobby', start);
  expect((await startMatch(a, lobby.id)).match!.mode).toBe('duel');
});

test('both start on 6000 health and the state carries the round’s multiplier', async () => {
  const s = await duel();
  expect(healths(s)).toEqual([6000, 6000]);
  expect(s.match).toMatchObject({ multiplier: 1, total_rounds: null, teams: null });
  expect((await skipTo(s, 5)).match).toMatchObject({ round_no: 5, multiplier: 1.5 });
  expect((await skipTo(s, 7)).match).toMatchObject({ round_no: 7, multiplier: 2.5 });
});

test('the lower scorer loses the gap: 5000 against 3200 leaves 6000 and 4200', async () => {
  const s = await duel();
  const done = await playRound(s, { [a]: answerOf(s), [b]: pinFor(s, 3200) });
  expect(done.match!.phase).toBe('results');
  expect(done.match!.result!.guesses.map((g) => g.score)).toEqual([5000, 3200]);
  expect(done.match!.result!.damage).toEqual({ to_player: b, to_team: null, amount: 1800 });
  expect(damages(done)).toEqual([0, 1800]);
  expect(healths(done)).toEqual([6000, 4200]);

  // The health carries over, and the other player can lose some too.
  const next = await nextRound(a, s.match!.match_id);
  expect(healths(next)).toEqual([6000, 4200]);
  const second = await playRound(next, { [a]: pinFor(next, 3000), [b]: pinFor(next, 4000) });
  expect(second.match!.result!.damage).toEqual({ to_player: a, to_team: null, amount: 1000 });
  expect(healths(second)).toEqual([5000, 4200]);
});

test('equal scores, and a round nobody guesses, do no damage', async () => {
  const s = await duel();
  const equal = await playRound(s, { [a]: pinFor(s, 4000), [b]: pinFor(s, 4000) });
  expect(equal.match!.result!.damage).toBeNull();
  expect(damages(equal)).toEqual([0, 0]);
  expect(healths(equal)).toEqual([6000, 6000]);

  const next = await nextRound(a, s.match!.match_id);
  const empty = await playRound(next, { [a]: null, [b]: null });
  expect(empty.match).toMatchObject({ phase: 'results', round_no: 2 });
  expect(empty.match!.result!.damage).toBeNull();
  expect(damages(empty)).toEqual([0, 0]);
  expect(healths(empty)).toEqual([6000, 6000]);
});

test('no guess against a guess takes the full score as damage', async () => {
  const s = await duel();
  const done = await playRound(s, { [a]: null, [b]: pinFor(s, 4000) });
  expect(done.match!.result!.damage).toEqual({ to_player: a, to_team: null, amount: 4000 });
  expect(damages(done)).toEqual([4000, 0]);
  expect(healths(done)).toEqual([2000, 6000]);
});

test('the first guess brings the deadline to 15 s from then when that is sooner, and not when it is later', async () => {
  const s = await duel(60);
  expect(secondsLeft(s)).toBe(63);
  const guessed = await guess(a, s, answerOf(s));
  expect(guessed.match!.phase).toBe('guessing');
  expect(secondsLeft(guessed)).toBe(15);

  const [d, e] = [await newUser(), await newUser()];
  const short = await begin('duel', [d, e], 10);
  const after = await guess(d, short, answerOf(short));
  expect(after.match!.phase).toBe('guessing');
  expect(after.match!.deadline).toBe(short.match!.deadline);
});

test('a round restarted by a bad location forgets the first guess', async () => {
  const s = await duel();
  await guess(a, s, answerOf(s));
  const restarted = await rpc<State>(b, 'match_report_bad', {
    p_match_id: s.match!.match_id,
    p_round_no: 1,
  });
  expect(secondsLeft(restarted)).toBe(63);
  await afterRestart(s.match!.match_id);
  expect(secondsLeft(await guess(b, restarted, answerOf(restarted)))).toBe(15);
});

test('from round 5 damage is multiplied: a gap of 1000 in round 5 costs 1500', async () => {
  const s = await skipTo(await duel(), 5);
  const done = await playRound(s, { [a]: answerOf(s), [b]: pinFor(s, 4000) });
  expect(done.match!.multiplier).toBe(1.5);
  expect(done.match!.result!.damage).toEqual({ to_player: b, to_team: null, amount: 1500 });
  expect(healths(done)).toEqual([6000, 4500]);
});

test('health stops at 0 and that ends the match: the other player wins with 200 XP and first_win', async () => {
  const s = await duel();
  const first = await playRound(s, { [a]: answerOf(s), [b]: null });
  expect(first.match).toMatchObject({ phase: 'results', winners: null });
  expect(healths(first)).toEqual([6000, 1000]);

  const next = await nextRound(a, s.match!.match_id);
  const last = await playRound(next, { [a]: answerOf(next), [b]: null });
  // What the last round cost is shown before who won.
  expect(last.match).toMatchObject({ phase: 'results', status: 'finished', winners: null });
  expect(last.match!.result!.damage).toMatchObject({ to_player: b, amount: 5000 });
  expect(healths(last)).toEqual([6000, 0]);
  const done = await nextRound(a, s.match!.match_id);
  expect(healths(done)).toEqual([6000, 0]);
  expect(done.match).toMatchObject({
    status: 'finished',
    phase: 'over',
    winners: [a],
    winning_team: null,
    xp_gained: 200,
  });
  expect(places(done)).toEqual([1, 2]);
  expect((await stateOf(b, s)).match!.xp_gained).toBe(100);
  expect([await firstWin(a), await firstWin(b)]).toEqual([true, false]);
});

test('a winner who leaves while the last results show has still won', async () => {
  const s = await duel();
  await playRound(s, { [a]: answerOf(s), [b]: null });
  const next = await nextRound(a, s.match!.match_id);
  await playRound(next, { [a]: answerOf(next), [b]: null });
  await leave(a, s);
  expect((await stateOf(b, s)).match!.phase).toBe('results');
  const done = await nextRound(b, s.match!.match_id);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a], xp_gained: 100 });
  expect([await firstWin(a), await firstWin(b)]).toEqual([true, false]);
});

test.each(['duel', 'team_duel'])(
  'a %s that one side leaves before anyone has guessed has no winner',
  async (mode) => {
    const s = await begin(mode, [a, b]);
    await leave(b, s);
    const done = await stateOf(a, s);
    expect(done.match).toMatchObject({ status: 'abandoned', phase: 'over', winners: [] });
    expect(done.match).toMatchObject({ winning_team: null, xp_gained: 0 });
    expect(places(done)).toEqual([null, null]);
    expect(await firstWin(a)).toBe(false);
  },
);

test('a duel that reaches round 30 with no guess in it at all has no winner', async () => {
  const s = await skipTo(await duel(), 30);
  const done = await playLastRound(s, { [a]: null, [b]: null });
  expect(done.match).toMatchObject({ status: 'abandoned', winners: [], xp_gained: 0 });
});

test('a player who leaves a duel loses at once', async () => {
  const s = await duel();
  await playRound(s, { [a]: answerOf(s), [b]: pinFor(s, 3200) });
  await leave(a, s); // ahead on health
  const done = await stateOf(b, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [b], xp_gained: 200 });
  expect(places(done)).toEqual([2, 1]);
});

test('round 30 ends an undecided duel: higher health wins, equal health makes both winners', async () => {
  const s = await duel();
  await playRound(s, { [a]: pinFor(s, 4000), [b]: answerOf(s) });
  const late = await skipTo(s, 29);
  const going = await playRound(late, { [a]: answerOf(late), [b]: answerOf(late) });
  expect(going.match!.phase).toBe('results');
  const last = await nextRound(a, s.match!.match_id);
  const done = await playLastRound(last, { [a]: answerOf(last), [b]: answerOf(last) });
  expect(healths(done)).toEqual([5000, 6000]);
  expect(done.match).toMatchObject({ status: 'finished', round_no: 30, winners: [b] });
  expect(places(done)).toEqual([2, 1]);

  const [d, e] = [await newUser(), await newUser()];
  const level = await skipTo(await begin('duel', [d, e]), 30);
  const tied = await playLastRound(level, { [d]: answerOf(level), [e]: answerOf(level) });
  expect(tied.match).toMatchObject({ status: 'finished', winners: [d, e], xp_gained: 200 });
  expect(places(tied)).toEqual([1, 1]);
});

// Team Duel ---------------------------------------------------------------------------------------

test('team duel: teams are required, each with a player', async () => {
  const { lobby } = await makeLobby(a, { mode: 'team_duel' });
  await joinAll(lobby.code, [b]);
  await rpc(b, 'set_team', { p_lobby_id: lobby.id, p_team: 1 });
  expect(await rpcError(a, 'start_match', { p_lobby_id: lobby.id })).toBe('bad_teams');
  await rpc(b, 'set_team', { p_lobby_id: lobby.id, p_team: 2 });
  const s = await startMatch(a, lobby.id);
  expect(s.match!.players.map((p) => p.team)).toEqual([1, 2]);
  expect(healths(s)).toEqual([null, null]); // health is the team's
  expect(s.match!.teams).toEqual([
    { team: 1, health: 6000 },
    { team: 2, health: 6000 },
  ]);
});

test('team duel: a team scores its best member’s round, the countdown is 20 s, and health is shared', async () => {
  const s = await teamDuel();
  expect(s.match!.players.map((p) => p.team)).toEqual([1, 2, 1]);
  const first = await guess(c, s, pinFor(s, 1000));
  expect(secondsLeft(first)).toBe(20);
  const second = await guess(a, s, answerOf(s));
  expect(second.match!.deadline).toBe(first.match!.deadline);

  const done = await guess(b, s, pinFor(s, 3000));
  expect(done.match!.result!.damage).toEqual({ to_player: null, to_team: 2, amount: 2000 });
  expect(damages(done)).toEqual([0, 2000, 0]);
  expect(done.match!.teams).toEqual([
    { team: 1, health: 6000 },
    { team: 2, health: 4000 },
  ]);

  // Team 1 loses this one, and both its members share the damage.
  const next = await nextRound(a, s.match!.match_id);
  const pins = { [a]: pinFor(next, 3000), [b]: pinFor(next, 4000), [c]: null };
  const after = await playRound(next, pins);
  expect(after.match!.result!.damage).toEqual({ to_player: null, to_team: 1, amount: 1000 });
  expect(damages(after)).toEqual([1000, 0, 1000]);
  expect(after.match!.teams).toEqual([
    { team: 1, health: 5000 },
    { team: 2, health: 4000 },
  ]);
});

test('team duel: the team at 0 loses; every member of the winning team wins', async () => {
  const s = await teamDuel();
  await playRound(s, { [a]: answerOf(s), [b]: null, [c]: null });
  const next = await nextRound(a, s.match!.match_id);
  const done = await playLastRound(next, { [a]: null, [b]: null, [c]: answerOf(next) });
  expect(done.match).toMatchObject({
    status: 'finished',
    winners: [a, c],
    winning_team: 1,
    xp_gained: 200,
    teams: [
      { team: 1, health: 6000 },
      { team: 2, health: 0 },
    ],
  });
  expect(places(done)).toEqual([1, 2, 1]);
  expect((await stateOf(c, s)).match!.xp_gained).toBe(200);
  expect((await stateOf(b, s)).match!.xp_gained).toBe(100);
  expect([await firstWin(a), await firstWin(b), await firstWin(c)]).toEqual([true, false, true]);
});

test('team duel: a team whose last member leaves loses', async () => {
  const s = await teamDuel();
  await playRound(s, { [a]: null, [b]: answerOf(s), [c]: null });
  await leave(c, s);
  expect((await stateOf(a, s)).match!.status).toBe('active'); // a is still there
  await leave(b, s); // ahead on health
  const done = await stateOf(a, s);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a], winning_team: 1 });
  expect(places(done)).toEqual([1, 2, 3]); // c left too, so c does not win with the team
});

test('team duel: a guess still counts for the team when its player leaves before the round ends', async () => {
  const s = await teamDuel();
  await guess(c, s, answerOf(s));
  await guess(a, s, pinFor(s, 1000));
  await leave(c, s);
  const done = await guess(b, s, pinFor(s, 3000));
  expect(done.match!.result!.damage).toEqual({ to_player: null, to_team: 2, amount: 2000 });
});

test('team duel: equal health after round 30 makes everyone a winner, and no team', async () => {
  const s = await skipTo(await teamDuel(), 30);
  const done = await playLastRound(s, { [a]: answerOf(s), [b]: answerOf(s), [c]: null });
  expect(done.match).toMatchObject({
    status: 'finished',
    winners: [a, b, c],
    winning_team: null,
  });
});
