import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { haversineM } from '../src/lib/geo';
import { scoreForDistance } from '../src/lib/scoring';
import { makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, asAnon, asUser, closePools, newUser, overlap, rpc, rpcError } from './helpers';
import {
  afterRestart,
  answerOf,
  broadcasts,
  clearBroadcasts,
  expire,
  guess,
  joinAll,
  type Lobby,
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

const LOBBY_LOCK = 'select from app.lobbies where id = $1 for update';
const FAR = { lat: 0, lng: 0 }; // no pin on Auckland's maps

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const stateOf = (uid: string, lobbyId: string) =>
  rpc<State>(uid, 'get_lobby_state', { p_lobby_id: lobbyId });
const leave = (uid: string, lobbyId: string) => rpc(uid, 'leave_lobby', { p_lobby_id: lobbyId });
const rematch = (uid: string, lobbyId: string) =>
  rpc<State>(uid, 'rematch', { p_lobby_id: lobbyId });
const roundOf = (s: State) => ({ p_match_id: s.match!.match_id, p_round_no: s.match!.round_no });
const report = (uid: string, s: State) => rpc<State>(uid, 'match_report_bad', roundOf(s));
const guessError = (uid: string, s: State, { lat, lng } = answerOf(s)) =>
  rpcError(uid, 'match_guess', { ...roundOf(s), p_lat: lat, p_lng: lng });

const playerOf = (s: State, uid: string) => s.match!.players.find((p) => p.player_id === uid)!;
const guessOf = (s: State, uid: string) =>
  s.match!.result!.guesses.find((g) => g.player_id === uid)!;
const places = (s: State) => s.match!.players.map((p) => p.place);
const totals = (s: State) => s.match!.players.map((p) => p.total_score);

/** A lobby of these players with a running match, as its host, the first of them, sees it. */
async function begin(
  players: string[],
  opts: { rounds?: number; map?: string } = {},
): Promise<State> {
  const { rounds = 5, map } = opts;
  const { lobby } = await makeLobby(players[0], { map, settings: { ...S90, rounds } });
  await joinAll(lobby.code, players.slice(1));
  return startMatch(players[0], lobby.id);
}

/** Put the deadline of the match's current round this many seconds from now. */
async function setDeadline(s: State, seconds: number): Promise<void> {
  await admin.query(
    `update app.match_rounds set deadline = clock_timestamp() + make_interval(secs => $3)
     where match_id = $1 and round_no = $2`,
    [s.match!.match_id, s.match!.round_no, seconds],
  );
}

async function versionOf(lobbyId: string): Promise<number> {
  const { rows } = await admin.query<{ version: number }>(
    'select version::int from app.lobbies where id = $1',
    [lobbyId],
  );
  return rows[0].version;
}

/** Run `change`, and return how many versions it made and the events it broadcast. */
async function broadcastBy(lobby: Lobby, change: () => Promise<unknown>): Promise<unknown[]> {
  await clearBroadcasts(lobby.id);
  const before = await versionOf(lobby.id);
  await change();
  const sent = await broadcasts(lobby.id);
  const after = await versionOf(lobby.id);
  for (const message of sent)
    expect(message).toMatchObject({ event: 'changed', payload: { version: after } });
  expect(sent).toHaveLength(after - before);
  return sent;
}

/** What a player has: XP, whether they hold first_win, and whether they were seen just now. */
async function standing(uid: string): Promise<{ xp: number; first_win: boolean; seen: boolean }> {
  const { rows } = await admin.query<{ xp: number; first_win: boolean; seen: boolean }>(
    `select xp,
            exists (
              select from app.profile_badges
              where profile_id = id and badge_slug = 'first_win'
            ) as first_win,
            last_seen_at > now() - interval '1 hour' as seen
     from app.profiles where id = $1`,
    [uid],
  );
  return rows[0];
}

async function statusOf(panoId: string): Promise<string> {
  const { rows } = await admin.query<{ status: string }>(
    'select status from app.locations where pano_id = $1',
    [panoId],
  );
  return rows[0].status;
}

// Starting ----------------------------------------------------------------------------------------

test('start_match is host-only, needs 2 players for classic, and puts the lobby in_match', async () => {
  const { lobby } = await makeLobby(a);
  expect(await rpcError(a, 'start_match', { p_lobby_id: lobby.id })).toBe('not_enough_players');
  await joinAll(lobby.code, [b]);
  expect(await rpcError(b, 'start_match', { p_lobby_id: lobby.id })).toBe('not_host');
  expect(await rpcError(c, 'start_match', { p_lobby_id: lobby.id })).toBe('not_in_lobby');
  const s = await startMatch(a, lobby.id);
  expect(s.lobby.status).toBe('in_match');
  expect(s.match!.players.map((p) => p.player_id)).toEqual([a, b]);
});

test('start_match counts players by the mode, and wants somebody in each team', async () => {
  const duel = (await makeLobby(a, { mode: 'duel' })).lobby;
  await joinAll(duel.code, [b, c]);
  expect(await rpcError(a, 'start_match', { p_lobby_id: duel.id })).toBe('too_many_players');

  const teams = (await makeLobby(a, { mode: 'team_duel' })).lobby;
  await joinAll(teams.code, [b]);
  await rpc(b, 'set_team', { p_lobby_id: teams.id, p_team: 1 });
  expect(await rpcError(a, 'start_match', { p_lobby_id: teams.id })).toBe('bad_teams');
});

test('a started match shows round 1 in the guessing phase with a panorama id and no position', async () => {
  const s = await begin([a, b]);
  const m = s.match!;
  expect(m).toMatchObject({
    mode: 'classic',
    status: 'active',
    phase: 'guessing',
    round_no: 1,
    total_rounds: 5,
    multiplier: 1,
    phase_ends_at: null,
    teams: null,
    result: null,
    my_guess: null,
    i_am_in: true,
    winners: null,
    winning_team: null,
    xp_gained: null,
    settings: S90,
  });
  expect(m.map.slug).toBe('central');
  expect(m.heading).toBeGreaterThanOrEqual(0);
  expect(m.heading).toBeLessThan(360);
  expect(Object.keys(m.target!)).toEqual(['pano_id']);
  expect(Date.parse(m.deadline!) - Date.parse(m.started_at!)).toBe((3 + 90) * 1000);
  expect(JSON.stringify(s)).not.toContain(String(answerOf(s).lat).slice(0, 8) + '"'); // no coordinate outside the fixture id
  expect(JSON.stringify(s)).not.toContain('"lat"');
  expect(JSON.stringify(s)).not.toContain('suburb');
  expect(m.players[0]).toEqual({
    player_id: a,
    nickname: s.members[0].nickname,
    team: null,
    in_match: true,
    left: false,
    has_guessed: false,
    total_score: 0,
    health: null,
    lives: null,
    eliminated_round: null,
    place: null,
  });
});

// Guessing ----------------------------------------------------------------------------------------

test('while guessing, others see that a player has guessed but not where; the guesser sees my_guess', async () => {
  const s = await begin([a, b]);
  const pin = offset(answerOf(s), 500);
  const mine = (await guess(a, s, pin)).match!;
  expect(mine).toMatchObject({ phase: 'guessing', my_guess: pin, result: null });
  expect(mine.players.map((p) => p.has_guessed)).toEqual([true, false]);

  const theirs = await stateOf(b, s.lobby.id);
  expect(theirs.match).toMatchObject({ phase: 'guessing', my_guess: null, result: null });
  expect(theirs.match!.players.map((p) => p.has_guessed)).toEqual([true, false]);
  expect(totals(theirs)).toEqual([0, 0]);
  expect(JSON.stringify(theirs)).not.toMatch(/"lat"|"distance_m"|"score"/);
});

test('the round resolves when the last awaited guess arrives, with every pin, distance, score and the answer', async () => {
  const s = await begin([a, b]);
  const answer = answerOf(s);
  const pin = offset(answer, 1000);
  await guess(a, s, answer);
  const done = await guess(b, s, pin);
  const m = done.match!;
  const distance = haversineM(answer, pin);
  const score = scoreForDistance(distance, m.map.scale_m);

  expect(m).toMatchObject({ phase: 'results', round_no: 1, target: null, heading: null });
  expect(m).toMatchObject({ started_at: null, deadline: null });
  const showsFor = Date.parse(m.phase_ends_at!) - Date.parse(done.server_now);
  expect(Math.round(showsFor / 1000)).toBe(8);
  expect(m.result).toMatchObject({
    round_no: 1,
    actual: answer,
    actual_suburb: null,
    damage: null,
  });
  expect(m.result!.guesses.map((g) => g.player_id)).toEqual([a, b]);
  expect(guessOf(done, a)).toEqual({
    player_id: a,
    guess: answer,
    distance_m: 0,
    score: 5000,
    correct: null,
    life_lost: null,
    lives_lost: null,
    eliminated: false,
    damage: null,
  });
  expect(guessOf(done, b)).toMatchObject({ guess: pin, score });
  expect(guessOf(done, b).distance_m).toBeCloseTo(distance, 3);
  expect(totals(done)).toEqual([5000, score]);
  expect((await stateOf(a, s.lobby.id)).match!.result).toEqual(m.result);

  const next = await nextRound(a, m.match_id);
  expect(next.match!.players.map((p) => p.has_guessed)).toEqual([false, false]);
  expect(totals(next)).toEqual([5000, score]);
});

test('a round with a missing guess resolves only on a tick after the deadline plus 2 s; the absent player scores 0', async () => {
  const s = await begin([a, b]);
  await guess(a, s, answerOf(s));
  await setDeadline(s, -1);
  expect((await tick(a, s.match!.match_id)).match!.phase).toBe('guessing');
  await setDeadline(s, -2.1);
  const done = await tick(a, s.match!.match_id);
  expect(done.match!.phase).toBe('results');
  expect(guessOf(done, b)).toMatchObject({ guess: null, distance_m: null, score: 0 });
  expect(done.match!.players.map((p) => p.has_guessed)).toEqual([true, false]);
  expect(totals(done)).toEqual([5000, 0]);
});

test('match_tick before anything is due changes nothing and broadcasts nothing', async () => {
  const s = await begin([a, b]);
  const same = async () => {
    const before = await stateOf(a, s.lobby.id);
    expect(
      await broadcastBy(s.lobby, async () =>
        expect({ ...(await tick(a, s.match!.match_id)), server_now: '' }).toEqual({
          ...before,
          server_now: '',
        }),
      ),
    ).toEqual([]);
  };
  await same(); // guessing
  await guess(a, s, answerOf(s));
  await guess(b, s, answerOf(s));
  await same(); // results
  await leave(b, s.lobby.id);
  await same(); // over
});

test('after the results phase a tick starts the next round on a new location; a second tick does nothing', async () => {
  const s = await begin([a, b], { rounds: 10 });
  const seen = [s.match!.target!.pano_id];
  let state = s;
  for (let round = 2; round <= 6; round += 1) {
    await playRound(state, { [a]: answerOf(state), [b]: answerOf(state) });
    state = await nextRound(b, s.match!.match_id);
    expect(state.match).toMatchObject({ phase: 'guessing', round_no: round, result: null });
    expect(state.match).toMatchObject({ my_guess: null, phase_ends_at: null });
    seen.push(state.match!.target!.pano_id);
  }
  expect(new Set(seen).size).toBe(6);
  const again = await tick(a, s.match!.match_id);
  expect(again.match).toEqual(state.match);
  expect(again.lobby.version).toBe(state.lobby.version);
});

test('two ticks at once start one round; two guesses at once from one player record one', async () => {
  const s = await begin([a, b, c]);
  const pin = answerOf(s);
  const guesses = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => guess(a, s, pin), () => guess(a, s, offset(pin, 2000))],
  );
  expect(guesses.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const refused = guesses.find((r) => r.status === 'rejected')!;
  expect((refused.reason as Error).message).toBe('already_guessed');

  // Two ticks that both find the round overdue resolve it once.
  await expire(s.match!.match_id);
  const resolving = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => tick(a, s.match!.match_id), () => tick(b, s.match!.match_id)],
  );
  expect(resolving.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const done = await stateOf(a, s.lobby.id);
  expect(done.match!.result!.guesses).toHaveLength(3);
  expect(totals(done)).toEqual([guessOf(done, a).score, 0, 0]);

  await expire(s.match!.match_id);
  const starting = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => tick(a, s.match!.match_id), () => tick(b, s.match!.match_id)],
  );
  expect(starting.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const next = await stateOf(a, s.lobby.id);
  expect(next.match).toMatchObject({ phase: 'guessing', round_no: 2 });
  expect(next.lobby.version).toBe(done.lobby.version + 1);
});

test('the last two guesses at once both count, and resolve the round once', async () => {
  const s = await begin([a, b]);
  const results = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => guess(a, s, answerOf(s)), () => guess(b, s, answerOf(s))],
  );
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const done = await stateOf(a, s.lobby.id);
  expect(done.match).toMatchObject({ phase: 'results', round_no: 1 });
  expect(totals(done)).toEqual([5000, 5000]);
});

test('a guess in the same instant as the resolving tick is either counted or refused with round_over, never lost silently', async () => {
  // The guess arrives in time and the tick when the round is overdue, while both wait for the lock.
  const s = await begin([a, b, c]);
  await setDeadline(s, -1.5); // 0.5 s of the grace left
  const counted = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => guess(a, s, answerOf(s)), () => sleep(650).then(() => tick(b, s.match!.match_id))],
  );
  expect(counted.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const first = await stateOf(a, s.lobby.id);
  expect(first.match!.phase).toBe('results');
  expect(totals(first)).toEqual([5000, 0, 0]);

  // The guess gets the lock after the tick that resolves the round.
  const next = await nextRound(a, s.match!.match_id);
  await expire(s.match!.match_id);
  const [ticked, late] = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => tick(b, s.match!.match_id), () => sleep(200).then(() => guess(a, next, answerOf(next)))],
  );
  expect(ticked.status).toBe('fulfilled');
  expect(late.status === 'rejected' && (late.reason as Error).message).toBe('round_over');
  const second = await stateOf(a, s.lobby.id);
  expect(guessOf(second, a)).toMatchObject({ guess: null, score: 0 });
  expect(totals(second)).toEqual([5000, 0, 0]);
});

describe('refused guesses', () => {
  /** What makes each guess wrong: given round 1 of a and b, it returns the error of the guess. */
  const cases: Record<string, (s: State) => Promise<string>> = {
    'a second guess': async (s) => {
      await guess(a, s, answerOf(s));
      return guessError(a, s);
    },
    'a guess for the previous round': async (s) => {
      await playRound(s, { [a]: answerOf(s), [b]: answerOf(s) });
      await nextRound(a, s.match!.match_id);
      return guessError(a, s);
    },
    'a guess 3 s after the deadline': async (s) => {
      await setDeadline(s, -3);
      return guessError(a, s);
    },
    'a guess during results': async (s) => {
      await playRound(s, { [a]: answerOf(s), [b]: answerOf(s) });
      return guessError(a, s);
    },
    'a guess after the match': async (s) => {
      await leave(b, s.lobby.id);
      return guessError(a, s);
    },
    'a pin far outside Auckland': (s) => guessError(a, s, FAR),
    'a pin that is not there': (s) =>
      rpcError(a, 'match_guess', { ...roundOf(s), p_lat: null, p_lng: null }),
    'a guess from a lobby member who joined after the start': async (s) => {
      await joinAll(s.lobby.code, [c]);
      return guessError(c, s);
    },
    'a guess from a stranger': (s) => guessError(c, s),
    'a guess for a match that does not exist': (s) =>
      rpcError(a, 'match_guess', { ...roundOf(s), p_match_id: a, p_lat: 0, p_lng: 0 }),
  };

  test.each([
    ['a second guess', 'already_guessed'],
    ['a guess for the previous round', 'round_over'],
    ['a guess 3 s after the deadline', 'round_over'],
    ['a guess during results', 'round_over'],
    ['a guess after the match', 'round_over'],
    ['a pin far outside Auckland', 'invalid_guess'],
    ['a pin that is not there', 'invalid_guess'],
    ['a guess from a lobby member who joined after the start', 'not_in_match'],
    ['a guess from a stranger', 'not_in_lobby'],
    ['a guess for a match that does not exist', 'unknown_match'],
  ])('%s fails with %s', async (what, code) => {
    expect(await cases[what](await begin([a, b]))).toBe(code);
  });
});

test('a guess 1 s after the deadline still counts', async () => {
  const s = await begin([a, b]);
  await setDeadline(s, -1);
  await guess(a, s, answerOf(s));
  const done = await guess(b, s, answerOf(s));
  expect(totals(done)).toEqual([5000, 5000]);
});

// Ending ------------------------------------------------------------------------------------------

test('five rounds finish the match: highest total wins, places are set, everyone gets 100 XP and the winner 200 and first_win', async () => {
  const s = await begin([a, b, c]);
  let state = s;
  for (let round = 1; round <= 5; round += 1) {
    if (round > 1) state = await nextRound(a, s.match!.match_id);
    const answer = answerOf(state);
    state = await playRound(state, {
      [a]: offset(answer, 3000),
      [b]: answer,
      [c]: offset(answer, 1000),
    });
    if (round < 5) expect(state.match).toMatchObject({ phase: 'results', status: 'active' });
  }

  // The last round shows its results like any other. Only the status tells that it was the last.
  expect(state.match).toMatchObject({
    status: 'finished',
    phase: 'results',
    round_no: 5,
    winners: null,
    winning_team: null,
    xp_gained: null,
    result: { round_no: 5 },
  });
  const showsFor = Date.parse(state.match!.phase_ends_at!) - Date.parse(state.server_now);
  expect(showsFor).toBeGreaterThan(7000);
  expect(showsFor).toBeLessThanOrEqual(8000);
  expect(places(state)).toEqual([null, null, null]);
  expect((await tick(a, s.match!.match_id)).match).toEqual(state.match);
  expect(await rpcError(a, 'rematch', { p_lobby_id: s.lobby.id })).toBe('match_running');

  const last = state;
  state = await nextRound(c, s.match!.match_id);
  expect(state.match!.result).toEqual(last.match!.result);
  expect(state.match).toMatchObject({
    status: 'finished',
    phase: 'over',
    phase_ends_at: null,
    round_no: 5,
    winners: [b],
    winning_team: null,
    xp_gained: 100,
    result: { round_no: 5 },
  });
  expect(places(state)).toEqual([3, 1, 2]);
  expect(playerOf(state, b).total_score).toBe(25000);
  expect((await stateOf(b, s.lobby.id)).match!.xp_gained).toBe(200);
  expect(await standing(a)).toMatchObject({ xp: 100, first_win: false });
  expect(await standing(b)).toMatchObject({ xp: 200, first_win: true });
  expect(await standing(c)).toMatchObject({ xp: 100, first_win: false });
  expect(state.lobby.status).toBe('in_match'); // until the host goes back to the lobby
});

test('leaving while the last results show changes nothing: who won is settled, with their XP', async () => {
  const s = await begin([a, b], { rounds: 1 });
  await playRound(s, { [a]: answerOf(s), [b]: null });
  await leave(a, s.lobby.id); // the winner, and the host
  const showing = await stateOf(b, s.lobby.id);
  expect(showing.match).toMatchObject({ phase: 'results', status: 'finished' });
  const done = await nextRound(b, s.match!.match_id);
  expect(done.match).toMatchObject({ phase: 'over', winners: [a], xp_gained: 100 });
  expect(playerOf(done, a)).toMatchObject({ left: false, place: 1 });
  expect(await standing(a)).toMatchObject({ xp: 200, first_win: true });
  expect(await standing(b)).toMatchObject({ xp: 100, first_win: false });
});

test('two ticks at once after the last results show the final standings once', async () => {
  const s = await begin([a, b], { rounds: 1 });
  const { lobby } = await playRound(s, { [a]: answerOf(s), [b]: null });
  await expire(s.match!.match_id);
  const ticks = await overlap(
    LOBBY_LOCK,
    [s.lobby.id],
    [() => tick(a, s.match!.match_id), () => tick(b, s.match!.match_id)],
  );
  expect(ticks.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  expect((await stateOf(a, s.lobby.id)).lobby.version).toBe(lobby.version + 1);
  expect(await standing(a)).toMatchObject({ xp: 200 });
});

test('a match in which nobody ever guessed pays nothing, and nobody wins it', async () => {
  const s = await begin([a, b], { rounds: 1 });
  const last = await playRound(s, { [a]: null, [b]: null });
  expect(last.match).toMatchObject({ phase: 'results', status: 'abandoned' });
  const done = await nextRound(a, s.match!.match_id);
  expect(done.match).toMatchObject({
    phase: 'over',
    status: 'abandoned',
    winners: [],
    xp_gained: 0,
    result: { round_no: 1 },
  });
  expect(places(done)).toEqual([null, null]);
  expect(done.match!.players).toHaveLength(2);
  for (const uid of [a, b]) expect(await standing(uid)).toMatchObject({ xp: 0, first_win: false });
  expect((await rematch(a, s.lobby.id)).lobby.status).toBe('open');
});

test('a walkover before anyone has guessed pays nothing; one guess makes it a win', async () => {
  const s = await begin([a, b]);
  await leave(b, s.lobby.id);
  const empty = await stateOf(a, s.lobby.id);
  expect(empty.match).toMatchObject({ phase: 'over', status: 'abandoned', winners: [], xp_gained: 0 });
  expect(await standing(a)).toMatchObject({ xp: 0, first_win: false });

  await rematch(a, s.lobby.id);
  await joinAll(s.lobby.code, [b]);
  const again = await startMatch(a, s.lobby.id);
  await guess(a, again, answerOf(again));
  await leave(b, s.lobby.id);
  const won = await stateOf(a, s.lobby.id);
  expect(won.match).toMatchObject({ phase: 'over', status: 'finished', winners: [a], xp_gained: 200 });
  expect(await standing(a)).toMatchObject({ xp: 200, first_win: true });
});

test('a tie on total goes to the smaller total distance; a full tie makes both winners', async () => {
  const near = await begin([a, b, c], { rounds: 1 });
  // All three are within the 15 m of a perfect score.
  const decided = await playLastRound(near, {
    [a]: offset(answerOf(near), 10),
    [b]: offset(answerOf(near), 5),
    [c]: offset(answerOf(near), 10),
  });
  expect(totals(decided)).toEqual([5000, 5000, 5000]);
  expect(places(decided)).toEqual([2, 1, 2]);
  expect(decided.match!.winners).toEqual([b]);

  await rematch(a, near.lobby.id);
  const again = await startMatch(a, near.lobby.id);
  const pin = offset(answerOf(again), 5);
  const shared = await playLastRound(again, { [a]: pin, [b]: pin, [c]: offset(answerOf(again), 9) });
  expect(places(shared)).toEqual([1, 1, 3]);
  expect(shared.match!.winners).toEqual([a, b]);
  expect(await standing(a)).toMatchObject({ xp: 300, first_win: true });
});

test('no guess counts as the map’s scale in the total distance', async () => {
  const s = await begin([a, b]);
  await playRound(s, { [a]: answerOf(s), [b]: null });
  const { rows } = await admin.query<{ total_distance_m: number }>(
    'select total_distance_m from app.match_players where match_id = $1 order by joined_at',
    [s.match!.match_id],
  );
  expect(rows.map((r) => r.total_distance_m)).toEqual([0, s.match!.map.scale_m]);
});

test('a player who leaves mid-match is out: the round no longer waits for them and they get no XP', async () => {
  const s = await begin([a, b, c], { rounds: 1 });
  await guess(a, s, answerOf(s));
  await guess(b, s, offset(answerOf(s), 1000));
  await leave(c, s.lobby.id); // the last one awaited
  const done = await nextRound(a, s.match!.match_id);
  expect(done.match).toMatchObject({ status: 'finished', winners: [a] });
  expect(playerOf(done, c)).toMatchObject({ left: true, in_match: false, place: 3 });
  expect(done.match!.result!.guesses.map((g) => g.player_id)).toEqual([a, b]);
  expect(await standing(a)).toMatchObject({ xp: 200 });
  expect(await standing(c)).toMatchObject({ xp: 0 });
});

test('a player who leaves after guessing does not end the round for the others, and cannot win', async () => {
  const s = await begin([a, b, c], { rounds: 1 });
  await guess(a, s, answerOf(s)); // the host, and the best
  await leave(a, s.lobby.id);
  const open = await stateOf(b, s.lobby.id);
  expect(open.lobby.host_id).toBe(b);
  expect(open.match).toMatchObject({ phase: 'guessing', i_am_in: true });
  await joinAll(s.lobby.code, [a]); // coming back does not put them in the match again
  expect(await guessError(a, s)).toBe('not_in_match');
  await guess(b, s, offset(answerOf(s), 1000));
  await guess(c, s, offset(answerOf(s), 2000));
  const done = await nextRound(c, s.match!.match_id);
  expect(done.match!.winners).toEqual([b]);
  expect(places(done)).toEqual([3, 1, 2]);
  expect(await standing(a)).toMatchObject({ xp: 0, first_win: false });
  expect((await stateOf(a, s.lobby.id)).match).toMatchObject({ i_am_in: false, xp_gained: 0 });
});

test('when one of two players leaves, the other wins at once', async () => {
  const s = await begin([a, b]);
  await playRound(s, { [a]: null, [b]: answerOf(s) });
  await nextRound(a, s.match!.match_id);
  await leave(b, s.lobby.id);
  const done = await stateOf(a, s.lobby.id);
  // The round being played is dropped; the result is the last one there was.
  expect(done.match).toMatchObject({
    status: 'finished',
    phase: 'over',
    round_no: 2,
    target: null,
    result: { round_no: 1 },
    winners: [a],
    xp_gained: 200,
  });
  expect(await standing(a)).toMatchObject({ xp: 200, first_win: true });
  expect(await standing(b)).toMatchObject({ xp: 0, first_win: false });
});

test('leaving after the end changes nothing in the match', async () => {
  const s = await begin([a, b], { rounds: 1 });
  const done = await playLastRound(s, { [a]: answerOf(s), [b]: null });
  await leave(b, s.lobby.id);
  expect((await stateOf(a, s.lobby.id)).match).toEqual(done.match);
});

test('two rounds running with no guess at all abandon the match: no winner, no XP', async () => {
  const s = await begin([a, b]);
  // An empty round, then one with a guess, then two empty ones.
  await playRound(s, { [a]: null, [b]: null });
  const second = await nextRound(a, s.match!.match_id);
  await playRound(second, { [a]: answerOf(second), [b]: null });
  for (const phase of ['results', 'over']) {
    const state = await nextRound(a, s.match!.match_id);
    expect((await playRound(state, { [a]: null, [b]: null })).match!.phase).toBe(phase);
  }
  const done = await stateOf(a, s.lobby.id);
  expect(done.match).toMatchObject({ status: 'abandoned', round_no: 4, winners: [], xp_gained: 0 });
  expect(places(done)).toEqual([null, null]);
  expect(await standing(a)).toMatchObject({ xp: 0, first_win: false });
  expect((await rematch(a, s.lobby.id)).lobby.status).toBe('open');
});

test('a map that runs out of locations ends the match with the places as they stand', async () => {
  const s = await begin([a, b], { map: 'waiheke' });
  await playRound(s, { [a]: answerOf(s), [b]: null });
  const stale = `
    update app.locations set status = $1
    where status = $2 and id in (
      select location_id from app.map_locations ml
      join app.maps m on m.id = ml.map_id
      where m.slug = 'waiheke')`;
  await admin.query(stale, ['stale', 'verified']);
  const done = await nextRound(a, s.match!.match_id);
  await admin.query(stale, ['verified', 'stale']);
  expect(done.match).toMatchObject({ status: 'finished', round_no: 1, winners: [a] });
  expect(places(done)).toEqual([1, 2]);
});

test('finishing a match counts as being seen, which keeps the guest purge away', async () => {
  const s = await begin([a, b], { rounds: 1 });
  await admin.query(
    `update app.profiles set last_seen_at = now() - interval '91 days' where id = any ($1)`,
    [[a, b]],
  );
  await playRound(s, { [a]: answerOf(s), [b]: null });
  expect([await standing(a), await standing(b)]).toMatchObject([{ seen: true }, { seen: true }]);
});

/** Put the last time these players were seen, and the start of every match so far, 91 days back. */
async function ageBy91Days(uids: string[]): Promise<void> {
  await admin.query(
    `update app.profiles set last_seen_at = now() - interval '91 days' where id = any ($1)`,
    [uids],
  );
  await admin.query(`update app.matches set started_at = now() - interval '91 days'`);
}

/** Run the guest purge, and return which of these players it left. */
async function purge(uids: string[]): Promise<string[]> {
  await admin.query('select app.purge_idle_guests()');
  const { rows } = await admin.query<{ id: string }>(
    'select id from app.profiles where id = any ($1)',
    [uids],
  );
  return uids.filter((uid) => rows.some((row) => row.id === uid));
}

test('the guest purge keeps those who play only live matches', async () => {
  // a has XP from a match. Everyone has been idle too long, but is still in the lobby.
  const s = await begin([a, b], { rounds: 1 });
  await playLastRound(s, { [a]: answerOf(s), [b]: null });
  await joinAll(s.lobby.code, [c]);
  await ageBy91Days([a, b, c]);
  expect(await purge([a, b, c])).toEqual([a, b, c]);

  // Out of the lobby, those with XP stay and the one who never played goes.
  for (const uid of [a, b, c]) await leave(uid, s.lobby.id);
  expect(await purge([a, b, c])).toEqual([a, b]);
});

test('the guest purge counts taking part in a match as activity for 90 days', async () => {
  const s = await begin([a, b]);
  await guess(a, s, answerOf(s));
  await leave(a, s.lobby.id); // gives up, so there is no XP to keep the player by
  await admin.query(
    `update app.profiles set last_seen_at = now() - interval '91 days' where id = $1`,
    [a],
  );
  expect(await purge([a])).toEqual([a]);
  await ageBy91Days([a]);
  expect(await purge([a])).toEqual([]);
});

test('starting a match counts as being seen, as the match goes with its lobby', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b]);
  await ageBy91Days([a, b]);
  await startMatch(a, lobby.id);
  await admin.query('delete from app.lobbies where id = $1', [lobby.id]);
  expect(await purge([a, b])).toEqual([a, b]);
});

test.each([2, 3])('two accounts can be deleted together from a running match of %i', async (count) => {
  const s = await begin([a, b, c].slice(0, count));
  await guess(a, s, answerOf(s));
  await admin.query('delete from auth.users where id = any ($1)', [[a, b]]);
  const { rows } = await admin.query<{ status: string }>(
    'select status from app.matches where id = $1',
    [s.match!.match_id],
  );
  expect(rows[0].status).toBe('finished');
  if (count === 3) {
    const done = await stateOf(c, s.lobby.id);
    expect(done.match!.players.map((p) => p.player_id)).toEqual([c]);
    expect(done.match).toMatchObject({ winners: [c], xp_gained: 200 });
  }
});

// Bad locations -----------------------------------------------------------------------------------

test('match_report_bad restarts the round for everyone on a new location and discards its guesses, twice at most', async () => {
  const s = await begin([a, b]);
  await guess(a, s, answerOf(s));
  await setDeadline(s, 5);
  const swapped = await report(a, s);
  const m = swapped.match!;
  expect(m).toMatchObject({ phase: 'guessing', round_no: 1, my_guess: null });
  expect(m.target).not.toEqual(s.match!.target);
  expect(m.players.map((p) => p.has_guessed)).toEqual([false, false]);
  expect(Date.parse(swapped.server_now) - Date.parse(m.started_at!)).toBeLessThan(1000);
  expect(Date.parse(m.deadline!) - Date.parse(m.started_at!)).toBe((3 + 90) * 1000);
  expect((await stateOf(b, s.lobby.id)).match!.target).toEqual(m.target);
  expect(await statusOf(s.match!.target!.pano_id)).toBe('stale');

  const again = await report(a, s);
  const panos = [s, swapped, again].map((state) => state.match!.target!.pano_id);
  expect(new Set(panos).size).toBe(3);
  expect(await rpcError(a, 'match_report_bad', roundOf(s))).toBe('rate_limited'); // third

  // The round goes on as usual, and the next one allows two more.
  await afterRestart(s.match!.match_id);
  const done = await playRound(again, { [a]: answerOf(again), [b]: answerOf(again) });
  expect(totals(done)).toEqual([5000, 5000]);
  const next = await nextRound(a, s.match!.match_id);
  expect((await report(b, next)).match!.target).not.toEqual(next.match!.target);
});

test('a player can restart three rounds a match and no more, whoever it is that gains', async () => {
  let s = await begin([a, b]);
  for (let round = 1; round <= 3; round += 1) {
    await guess(a, s, answerOf(s));
    s = await report(b, s);
    expect(playerOf(s, a).has_guessed).toBe(false);
    await afterRestart(s.match!.match_id);
    await playRound(s, { [a]: answerOf(s), [b]: null });
    s = await nextRound(a, s.match!.match_id);
  }
  await guess(a, s, answerOf(s));
  expect(await rpcError(b, 'match_report_bad', roundOf(s))).toBe('rate_limited');
  expect(playerOf(await stateOf(a, s.lobby.id), a).has_guessed).toBe(true);
  // Each player has their own three, and so does each match.
  const swapped = await report(a, s);
  expect(swapped.match!.target).not.toEqual(s.match!.target);
});

test('players who report the same bad location at about the same time swap it once', async () => {
  const s = await begin([a, b, c]);
  const results = await overlap(LOBBY_LOCK, [s.lobby.id], [() => report(a, s), () => report(b, s)]);
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const swapped = await stateOf(c, s.lobby.id);
  const { pano_id } = swapped.match!.target!;
  expect(swapped.lobby.version).toBe(s.lobby.version + 1);
  expect((await report(c, s)).match).toEqual(swapped.match);
  expect(await statusOf(pano_id)).toBe('verified');

  // Once the new location has been up for 3 s, anyone's report is about that one.
  await admin.query(
    `update app.match_rounds set started_at = now() - interval '4 seconds' where match_id = $1`,
    [s.match!.match_id],
  );
  expect((await report(c, s)).match!.target!.pano_id).not.toBe(pano_id);
  expect(await statusOf(pano_id)).toBe('stale');
});

test('a match never deals a location again that was reported in it', async () => {
  const s = await begin([a, b]);
  // All the map's other locations but one have been reported, by someone past the daily limit.
  const { rows } = await admin.query<{ pano_id: string }>(
    `with others as (
       select l.id, l.pano_id, row_number() over (order by l.id) as n
       from app.match_rounds r
       join app.matches m on m.id = r.match_id
       join app.map_locations ml on ml.map_id = m.map_id and ml.location_id <> r.location_id
       join app.locations l on l.id = ml.location_id and l.status = 'verified'
       where r.match_id = $1
     ), reported as (
       insert into app.match_reports (match_id, round_no, location_id, player_id)
       select $1, 1, id, $2 from others where n > 1
     )
     select pano_id from others where n = 1`,
    [s.match!.match_id, b],
  );
  expect((await report(a, s)).match!.target).toEqual(rows[0]);
});

test('match_report_bad is for players still in, while the round is open', async () => {
  const s = await begin([a, b]);
  expect(await rpcError(c, 'match_report_bad', roundOf(s))).toBe('not_in_lobby');
  await joinAll(s.lobby.code, [c]);
  expect(await rpcError(c, 'match_report_bad', roundOf(s))).toBe('not_in_match');
  await setDeadline(s, -3);
  expect(await rpcError(a, 'match_report_bad', roundOf(s))).toBe('round_over');
  await tick(a, s.match!.match_id);
  expect(await rpcError(a, 'match_report_bad', roundOf(s))).toBe('round_over');
});

test('after ten reports in a day a player still restarts the round, but the location stays in the pool', async () => {
  const earlier = await begin([a, c]);
  await leave(a, earlier.lobby.id);
  const s = await begin([a, b]);
  const addReports = (count: number, age: string) =>
    admin.query(
      `insert into app.match_reports (match_id, round_no, location_id, player_id, reported_at)
       select r.match_id, 1, r.location_id, $2, now() - $4::interval
       from app.match_rounds r, generate_series(1, $3)
       where r.match_id = $1`,
      [earlier.match!.match_id, a, count, age],
    );
  await addReports(5, '25 hours'); // these no longer count
  await addReports(9, '23 hours');
  const tenth = await report(a, s);
  expect(await statusOf(s.match!.target!.pano_id)).toBe('stale');
  const eleventh = await report(a, s);
  expect(eleventh.match!.target).not.toEqual(tenth.match!.target);
  expect(await statusOf(tenth.match!.target!.pano_id)).toBe('verified');
});

/**
 * Start a solo game, and return what reports the location of its first round. It is on Waiheke, so it
 * never draws the location of a match on `central`.
 */
async function soloReporter(uid: string) {
  const { game_id } = await rpc<{ game_id: string }>(uid, 'start_game', {
    p_map_slug: 'waiheke',
    p_settings: { movement: 'move', time_limit_s: null, rounds: 5 },
  });
  const round = { p_game_id: game_id, p_round_no: 1 };
  const { target } = await rpc<{ target: { pano_id: string } }>(uid, 'get_round', { p_game_id: game_id });
  return { pano_id: target.pano_id, report: () => rpc(uid, 'report_bad_location', round) };
}

/**
 * Make it so that player `uid`, who has a solo game, has sent nine reports today: five solo, and four
 * in a live match they have left.
 */
async function addNineReports(uid: string): Promise<void> {
  const { rowCount } = await admin.query(
    `update app.games set bad_reports = 5
     where id = (select id from app.games where player_id = $1 limit 1)`,
    [uid],
  );
  expect(rowCount).toBe(1);
  const s = await begin([uid, c]);
  await leave(uid, s.lobby.id);
  await admin.query(
    `insert into app.match_reports (match_id, round_no, location_id, player_id)
     select r.match_id, 1, r.location_id, $2
     from app.match_rounds r, generate_series(1, 4)
     where r.match_id = $1`,
    [s.match!.match_id, uid],
  );
}

test.each(['live', 'solo'])(
  'solo and live reports share the ten a day: a %s report is the tenth, and no other counts',
  async (tenth) => {
    await soloReporter(a);
    await addNineReports(a);
    const s = await begin([a, b]);
    const solo = await soloReporter(a);
    const live = { pano_id: s.match!.target!.pano_id, report: () => report(a, s) };
    const [first, second] = tenth === 'live' ? [live, solo] : [solo, live];

    await first.report();
    expect(await statusOf(first.pano_id)).toBe('stale');
    await second.report();
    expect(await statusOf(second.pano_id)).toBe('verified');

    // Both rounds moved on all the same.
    expect((await stateOf(a, s.lobby.id)).match!.target!.pano_id).not.toBe(live.pano_id);
    const { rows } = await admin.query<{ used: number }>(
      `select count(*)::int as used from app.game_rounds r
       join app.games g on g.id = r.game_id
       join app.locations l on l.id = r.location_id
       where g.player_id = $1 and r.round_no = 1 and l.pano_id = $2`,
      [a, solo.pano_id],
    );
    expect(rows[0].used).toBe(0);
  },
);

test('a solo and a live report at the same time cannot pass the limit together', async () => {
  await soloReporter(a);
  await addNineReports(a);
  const s = await begin([a, b]);
  const solo = await soloReporter(a);
  const results = await overlap(
    'select from app.profiles where id = $1 for no key update',
    [a],
    [() => report(a, s), solo.report],
  );
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  const statuses = [await statusOf(s.match!.target!.pano_id), await statusOf(solo.pano_id)];
  expect(statuses.sort()).toEqual(['stale', 'verified']);
});

// Around a match ----------------------------------------------------------------------------------

test('rematch is host-only and only when the match is over; it reopens the lobby and clears ready', async () => {
  const { lobby } = await makeLobby(a, { settings: { ...S90, rounds: 1 } });
  await joinAll(lobby.code, [b]);
  await rpc(b, 'set_ready', { p_lobby_id: lobby.id, p_ready: true });
  const s = await startMatch(a, lobby.id);
  expect(await rpcError(b, 'rematch', { p_lobby_id: lobby.id })).toBe('not_host');
  expect(await rpcError(a, 'rematch', { p_lobby_id: lobby.id })).toBe('match_running');
  await playLastRound(s, { [a]: answerOf(s), [b]: answerOf(s) });
  expect(await rpcError(b, 'rematch', { p_lobby_id: lobby.id })).toBe('not_host');

  const open = await rematch(a, lobby.id);
  expect(open.lobby.status).toBe('open');
  expect(open.match).toBeNull();
  expect(open.members.map((m) => m.ready)).toEqual([false, false]);

  // A second press changes nothing.
  await rpc(b, 'set_ready', { p_lobby_id: lobby.id, p_ready: true });
  expect(await broadcastBy(lobby, () => rematch(a, lobby.id))).toEqual([]);
  expect((await stateOf(a, lobby.id)).members.map((m) => m.ready)).toEqual([false, true]);

  const next = await startMatch(a, lobby.id);
  expect(next.match).toMatchObject({ round_no: 1, phase: 'guessing' });
  expect(next.match!.match_id).not.toBe(s.match!.match_id);
  expect(totals(next)).toEqual([0, 0]);
});

test('when the host is gone after a match, another member takes over and goes back to the lobby', async () => {
  const s = await begin([a, b], { rounds: 1 });
  await playLastRound(s, { [a]: answerOf(s), [b]: answerOf(s) });
  await admin.query(
    `update app.lobby_players set seen_at = now() - interval '95 seconds' where player_id = $1`,
    [a],
  );
  expect((await stateOf(b, s.lobby.id)).lobby.host_away).toBe(true);
  const claimed = await rpc<State>(b, 'claim_host', { p_lobby_id: s.lobby.id });
  expect(claimed).toMatchObject({ lobby: { host_id: b, host_away: false }, match: { phase: 'over' } });
  expect((await rematch(b, s.lobby.id)).lobby.status).toBe('open');
});

test('a newcomer who joins mid-match sees the match with i_am_in false and is in the next one', async () => {
  const s = await begin([a, b], { rounds: 1 });
  const seen = await rpc<State>(c, 'join_lobby', { p_code: s.lobby.code });
  expect(seen.match).toMatchObject({ i_am_in: false, phase: 'guessing', xp_gained: null });
  expect(seen.match!.target).toEqual(s.match!.target);
  expect(seen.match!.players.map((p) => p.player_id)).toEqual([a, b]);

  // The round does not wait for them, and they may tick.
  await guess(a, s, answerOf(s));
  await expire(s.match!.match_id);
  await tick(c, s.match!.match_id);
  const done = await nextRound(c, s.match!.match_id);
  expect(done.match).toMatchObject({ phase: 'over', i_am_in: false, xp_gained: null });
  expect(await standing(c)).toMatchObject({ xp: 0 });

  await rematch(a, s.lobby.id);
  await startMatch(a, s.lobby.id);
  expect((await stateOf(c, s.lobby.id)).match!.i_am_in).toBe(true);
});

test('update_lobby, set_team and start_match fail with match_running during a match', async () => {
  const s = await begin([a, b]);
  const p_lobby_id = s.lobby.id;
  const update = { p_lobby_id, p_mode: 'duel', p_map_slug: 'south', p_settings: S90 };
  expect(await rpcError(a, 'update_lobby', update)).toBe('match_running');
  expect(await rpcError(a, 'set_team', { p_lobby_id, p_team: 1 })).toBe('match_running');
  expect(await rpcError(a, 'start_match', { p_lobby_id })).toBe('match_running');
});

test('every change broadcasts one version: a guess, a resolution, a tick that starts a round, the end', async () => {
  const { lobby } = await makeLobby(a, { settings: { ...S90, rounds: 2 } });
  await joinAll(lobby.code, [b, c]);
  let s = await stateOf(a, lobby.id);
  const once = async (change: () => Promise<unknown>) =>
    expect(await broadcastBy(lobby, change)).toHaveLength(1);

  await once(async () => (s = await startMatch(a, lobby.id)));
  await once(async () => (s = await report(a, s)));
  await afterRestart(s.match!.match_id);
  await once(() => guess(a, s, answerOf(s)));
  await once(() => guess(b, s, answerOf(s)));
  await once(() => guess(c, s, answerOf(s))); // resolves round 1
  await expire(s.match!.match_id);
  await once(async () => (s = await tick(a, s.match!.match_id))); // starts round 2
  await guess(a, s, answerOf(s));
  await guess(b, s, answerOf(s));
  await once(() => leave(c, lobby.id)); // resolves the last round
  await expire(s.match!.match_id);
  await once(() => tick(a, s.match!.match_id)); // shows the final standings
  expect((await stateOf(a, lobby.id)).match!.phase).toBe('over');
  await once(() => rematch(a, lobby.id));

  s = await startMatch(a, lobby.id);
  await expire(s.match!.match_id);
  await once(() => tick(a, s.match!.match_id)); // resolves an overdue round
  expect(await broadcastBy(lobby, () => guessError(a, s, FAR))).toEqual([]);
});

test('get_lobby_state never advances a match', async () => {
  const s = await begin([a, b]);
  await expire(s.match!.match_id);
  expect((await stateOf(a, s.lobby.id)).match).toMatchObject({ phase: 'guessing', round_no: 1 });
  await tick(a, s.match!.match_id);
  await expire(s.match!.match_id);
  expect((await stateOf(a, s.lobby.id)).match).toMatchObject({ phase: 'results', round_no: 1 });
});

test('match_tick is for members of the lobby', async () => {
  const s = await begin([a, b]);
  expect(await rpcError(c, 'match_tick', { p_match_id: s.match!.match_id })).toBe('not_in_lobby');
  expect(await rpcError(a, 'match_tick', { p_match_id: a })).toBe('unknown_match');
});

test('every match function refuses anon, and no match table is readable', async () => {
  const s = await begin([a, b]);
  const calls: [string, Record<string, unknown>][] = [
    ['start_match', { p_lobby_id: s.lobby.id }],
    ['match_guess', { ...roundOf(s), p_lat: 0, p_lng: 0 }],
    ['match_tick', { p_match_id: s.match!.match_id }],
    ['match_report_bad', roundOf(s)],
    ['rematch', { p_lobby_id: s.lobby.id }],
  ];
  for (const [fn, args] of calls)
    expect(await rpcError(null, fn, args), fn).toMatch(/permission denied/);
  for (const table of [
    'matches',
    'match_players',
    'match_rounds',
    'match_guesses',
    'match_reports',
  ]) {
    const sql = `select * from app.${table}`;
    await expect(asUser(a, (client) => client.query(sql))).rejects.toThrow(/permission denied/);
    await expect(asAnon((client) => client.query(sql))).rejects.toThrow(/permission denied/);
  }
});
