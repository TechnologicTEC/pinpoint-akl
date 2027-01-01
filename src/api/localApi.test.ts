import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFICIAL_MAPS, getMap } from '../data/maps';
import { EARTH_RADIUS_M, boundsContains } from '../lib/geo';
import { createRng } from '../lib/rng';
import {
  DEFAULT_SETTINGS,
  GameError,
  type GameApi,
  type GameErrorCode,
  type GameSettings,
  type GuessResult,
  type LatLng,
  type RoundInfo,
} from '../lib/types';
import { STORAGE_KEY, createLocalApi, type LocalApiDeps } from './localApi';

const T0 = Date.parse('2027-01-01T00:00:00.000Z');

function fakeStorage(initial?: string) {
  const items = new Map<string, string>();
  if (initial !== undefined) items.set(STORAGE_KEY, initial);
  const storage: LocalApiDeps['storage'] = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
  return { items, storage };
}

function setup(options: { storage?: LocalApiDeps['storage']; seed?: string } = {}) {
  const clock = { now: T0 };
  const storage = options.storage ?? fakeStorage().storage;
  const api = createLocalApi({
    storage,
    now: () => clock.now,
    random: createRng(options.seed ?? 'test'),
  });
  return { api, clock, storage };
}

/** The round's target as a position: the local backend never hands out panorama ids. */
function positionOf(round: RoundInfo): LatLng {
  if (!('lat' in round.target)) throw new Error('expected a position target');
  return round.target;
}

/** Fetches the current round and guesses exactly on its target. */
async function playPerfectRound(api: GameApi, gameId: string): Promise<GuessResult> {
  const round = await api.getRound(gameId);
  return api.submitGuess(gameId, round.roundNo, positionOf(round));
}

async function playToTheEnd(api: GameApi, gameId: string): Promise<GuessResult[]> {
  const { settings } = await api.getGame(gameId);
  const results: GuessResult[] = [];
  for (let i = 0; i < settings.rounds; i += 1) results.push(await playPerfectRound(api, gameId));
  return results;
}

async function expectGameError(promise: Promise<unknown>, code: GameErrorCode): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(GameError);
  expect((error as GameError).code).toBe(code);
}

function metresNorthOf(point: LatLng, metres: number): LatLng {
  return { lat: point.lat + (metres / EARTH_RADIUS_M) * (180 / Math.PI), lng: point.lng };
}

describe('listMaps', () => {
  it('lists the official maps', async () => {
    const { api } = setup();
    expect(await api.listMaps()).toEqual(OFFICIAL_MAPS);
  });
});

describe('starting a game', () => {
  it('hands out the first round of five inside the map', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);

    expect(round).toMatchObject({ roundNo: 1, totalRounds: 5, deadline: null, totalScore: 0 });
    expect(round.startedAt).toBe('2027-01-01T00:00:00.000Z');
    expect(boundsContains(getMap('city-centre')!.bounds, positionOf(round))).toBe(true);
    expect(Object.keys(round.target).sort()).toEqual(['lat', 'lng']);
  });

  it('returns the handle, and getGame adds the status', async () => {
    const { api } = setup();
    const settings: GameSettings = { movement: 'nomove', timeLimitS: 60, rounds: 3 };
    const game = await api.startGame('west', settings);

    expect(game.gameId).toMatch(/^[a-z0-9]{8,}$/);
    expect(game.map).toEqual(getMap('west'));
    expect(game.settings).toEqual(settings);
    expect(await api.getGame(game.gameId)).toEqual({ ...game, status: 'active' });

    await playToTheEnd(api, game.gameId);
    expect(await api.getGame(game.gameId)).toEqual({ ...game, status: 'finished' });
  });

  it('gives every round a whole-number heading from 0 to 359', async () => {
    const { api } = setup();
    const game = await api.startGame('auckland', { ...DEFAULT_SETTINGS, rounds: 10 });
    for (let i = 0; i < 10; i += 1) {
      const round = await api.getRound(game.gameId);
      expect(Number.isInteger(round.heading)).toBe(true);
      expect(round.heading).toBeGreaterThanOrEqual(0);
      expect(round.heading).toBeLessThanOrEqual(359);
      await api.submitGuess(game.gameId, round.roundNo, null);
    }
  });

  it('deals the same game again from the same random sequence', async () => {
    const first = setup({ seed: 'repeat' });
    const second = setup({ seed: 'repeat' });
    const a = await first.api.startGame('central', DEFAULT_SETTINGS);
    const b = await second.api.startGame('central', DEFAULT_SETTINGS);

    expect(b.gameId).toBe(a.gameId);
    expect(await second.api.getRound(b.gameId)).toEqual(await first.api.getRound(a.gameId));
  });

  it('gives different games different ids and locations', async () => {
    const { api } = setup();
    const a = await api.startGame('auckland', DEFAULT_SETTINGS);
    const b = await api.startGame('auckland', DEFAULT_SETTINGS);

    expect(b.gameId).not.toBe(a.gameId);
    expect((await api.getRound(b.gameId)).target).not.toEqual(
      (await api.getRound(a.gameId)).target,
    );
  });
});

describe('playing rounds', () => {
  it('uses five distinct targets over five rounds', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const targets = new Set<string>();
    for (let i = 0; i < 5; i += 1) {
      const round = await api.getRound(game.gameId);
      expect(round.roundNo).toBe(i + 1);
      targets.add(JSON.stringify(positionOf(round)));
      await api.submitGuess(game.gameId, round.roundNo, null);
    }
    expect(targets.size).toBe(5);
  });

  it('scores a guess on the target 5000 and adds the rounds up into the summary', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);

    const first = await api.getRound(game.gameId);
    const target = positionOf(first);
    const result = await api.submitGuess(game.gameId, 1, target);
    expect(result).toEqual({
      roundNo: 1,
      actual: target,
      guess: target,
      distanceM: 0,
      score: 5000,
      totalScore: 5000,
      finished: false,
    });

    const second = await api.getRound(game.gameId);
    expect(second).toMatchObject({ roundNo: 2, totalScore: 5000 });
    const missed = await api.submitGuess(game.gameId, 2, null);
    expect(missed).toMatchObject({ score: 0, totalScore: 5000, finished: false });

    const third = await playPerfectRound(api, game.gameId);
    expect(third).toMatchObject({ roundNo: 3, totalScore: 10000, finished: false });
    const fourth = await playPerfectRound(api, game.gameId);
    expect(fourth).toMatchObject({ roundNo: 4, totalScore: 15000, finished: false });
    clock.now = T0 + 90_000;
    const fifth = await playPerfectRound(api, game.gameId);
    expect(fifth).toMatchObject({ roundNo: 5, score: 5000, totalScore: 20000, finished: true });

    const summary = await api.getSummary(game.gameId);
    expect(summary.rounds).toHaveLength(5);
    expect(summary.rounds).toEqual([result, missed, third, fourth, fifth]);
    expect(summary.totalScore).toBe(20000);
    expect(summary.totalScore).toBe(summary.rounds.reduce((sum, round) => sum + round.score, 0));
    expect(summary).toMatchObject({
      gameId: game.gameId,
      map: game.map,
      settings: game.settings,
      finishedAt: '2027-01-01T00:01:30.000Z',
    });
  });

  it('scores a guess 1,000 m away on the Auckland map 4,493', async () => {
    const { api } = setup();
    const game = await api.startGame('auckland', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);
    const guess = metresNorthOf(positionOf(round), 1000);

    const result = await api.submitGuess(game.gameId, 1, guess);

    expect(result.guess).toEqual(guess);
    expect(result.distanceM).toBeCloseTo(1000, 3);
    expect(Math.abs(result.score - 4493)).toBeLessThanOrEqual(1);
  });

  it('records a round without a guess as zero', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);

    const result = await api.submitGuess(game.gameId, 1, null);

    expect(result).toEqual({
      roundNo: 1,
      actual: positionOf(round),
      guess: null,
      distanceM: null,
      score: 0,
      totalScore: 0,
      finished: false,
    });
  });

  it('records a guess that is not a real position as no guess', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await api.getRound(game.gameId);

    const result = await api.submitGuess(game.gameId, 1, { lat: Number.NaN, lng: 174.76 });

    expect(result).toMatchObject({ guess: null, distanceM: null, score: 0 });
  });

  it('finishes a one-round game on its only guess', async () => {
    const { api } = setup();
    const game = await api.startGame('east', { ...DEFAULT_SETTINGS, rounds: 1 });
    const result = await playPerfectRound(api, game.gameId);

    expect(result).toMatchObject({ roundNo: 1, finished: true });
    expect((await api.getSummary(game.gameId)).rounds).toEqual([result]);
  });
});

describe('the round timer', () => {
  const timed: GameSettings = { ...DEFAULT_SETTINGS, timeLimitS: 30 };

  it('sets the deadline the time limit after the first fetch of the round', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', timed);
    clock.now = T0 + 5_000;

    const round = await api.getRound(game.gameId);

    expect(round.startedAt).toBe('2027-01-01T00:00:05.000Z');
    expect(round.deadline).toBe('2027-01-01T00:00:35.000Z');
  });

  it('keeps the start and the deadline when the round is fetched again', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', timed);
    const first = await api.getRound(game.gameId);

    clock.now = T0 + 10_000;
    const again = await api.getRound(game.gameId);

    expect(again.startedAt).toBe(first.startedAt);
    expect(again.deadline).toBe(first.deadline);
    expect(again).toEqual(first);
  });

  it('scores a guess that arrives 31.9 s after the start', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', timed);
    const round = await api.getRound(game.gameId);

    clock.now = T0 + 31_900;
    const result = await api.submitGuess(game.gameId, 1, positionOf(round));

    expect(result).toMatchObject({ guess: positionOf(round), distanceM: 0, score: 5000 });
  });

  it('scores a guess that arrives exactly 2 s after the deadline', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', timed);
    const round = await api.getRound(game.gameId);

    clock.now = T0 + 32_000;
    const result = await api.submitGuess(game.gameId, 1, positionOf(round));

    expect(result.score).toBe(5000);
  });

  it('records a guess that arrives 32.1 s after the start as no guess', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', timed);
    const round = await api.getRound(game.gameId);

    clock.now = T0 + 32_100;
    const result = await api.submitGuess(game.gameId, 1, positionOf(round));

    expect(result).toMatchObject({ guess: null, distanceM: null, score: 0, totalScore: 0 });
    expect(result.actual).toEqual(positionOf(round));
    expect((await api.getRound(game.gameId)).roundNo).toBe(2);
  });

  it('times each round from its own first fetch', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', timed);
    await playPerfectRound(api, game.gameId);

    clock.now = T0 + 100_000;
    const second = await api.getRound(game.gameId);
    clock.now = T0 + 120_000;
    const result = await api.submitGuess(game.gameId, 2, positionOf(second));

    expect(second.deadline).toBe('2027-01-01T00:02:10.000Z');
    expect(result.score).toBe(5000);
  });

  it('never times out a game without a time limit', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);

    clock.now = T0 + 86_400_000;
    const result = await api.submitGuess(game.gameId, 1, positionOf(round));

    expect(result.score).toBe(5000);
  });
});

describe('the resolved answer', () => {
  it('replaces the seed position in the result and in the summary', async () => {
    const { api } = setup();
    const game = await api.startGame('auckland', { ...DEFAULT_SETTINGS, rounds: 1 });
    const round = await api.getRound(game.gameId);
    const resolved = metresNorthOf(positionOf(round), 80);

    const result = await api.submitGuess(game.gameId, 1, resolved, resolved);

    expect(result.actual).toEqual(resolved);
    expect(result.actual).not.toEqual(positionOf(round));
    expect(result).toMatchObject({ distanceM: 0, score: 5000 });
    expect((await api.getSummary(game.gameId)).rounds[0].actual).toEqual(resolved);
  });

  it('measures the guess from the resolved answer, not from the seed', async () => {
    const { api } = setup();
    const game = await api.startGame('auckland', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);
    const resolved = metresNorthOf(positionOf(round), 1000);

    const result = await api.submitGuess(game.gameId, 1, positionOf(round), resolved);

    expect(result.distanceM).toBeCloseTo(1000, 3);
    expect(result.score).toBeLessThan(5000);
  });

  it('is kept for a round without a guess', async () => {
    const { api } = setup();
    const game = await api.startGame('auckland', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);
    const resolved = metresNorthOf(positionOf(round), 80);

    const result = await api.submitGuess(game.gameId, 1, null, resolved);

    expect(result).toMatchObject({ actual: resolved, guess: null, score: 0 });
  });

  it('falls back to the seed position when it is not a real position', async () => {
    const { api } = setup();
    const game = await api.startGame('auckland', DEFAULT_SETTINGS);
    const round = await api.getRound(game.gameId);

    const result = await api.submitGuess(game.gameId, 1, null, { lat: 91, lng: Number.NaN });

    expect(result.actual).toEqual(positionOf(round));
  });
});

describe('reporting a bad location', () => {
  it('swaps in a target used nowhere else in the game, with a fresh start', async () => {
    const { api, clock } = setup();
    const game = await api.startGame('city-centre', { ...DEFAULT_SETTINGS, timeLimitS: 30 });
    const original = await api.getRound(game.gameId);

    clock.now = T0 + 7_000;
    const replacement = await api.reportBadLocation(game.gameId, 1);

    expect(replacement).toMatchObject({
      roundNo: 1,
      totalRounds: 5,
      totalScore: 0,
      startedAt: '2027-01-01T00:00:07.000Z',
      deadline: '2027-01-01T00:00:37.000Z',
    });
    expect(replacement.target).not.toEqual(original.target);
    expect(boundsContains(getMap('city-centre')!.bounds, positionOf(replacement))).toBe(true);
    expect(await api.getRound(game.gameId)).toEqual(replacement);

    const targets = [JSON.stringify(original.target)];
    for (let i = 0; i < 5; i += 1) {
      const round = await api.getRound(game.gameId);
      targets.push(JSON.stringify(round.target));
      await api.submitGuess(game.gameId, round.roundNo, null);
    }
    expect(new Set(targets).size).toBe(6);
  });

  it('never brings back a location that was reported, until the map runs out', async () => {
    const { api } = setup();
    const spare = getMap('waiheke')!.locationCount - 10;
    expect(spare).toBeGreaterThan(0);
    const game = await api.startGame('waiheke', { ...DEFAULT_SETTINGS, rounds: 10 });
    const targets = [JSON.stringify((await api.getRound(game.gameId)).target)];

    for (let i = 0; i < spare; i += 1) {
      targets.push(JSON.stringify((await api.reportBadLocation(game.gameId, 1)).target));
    }
    const lastGood = await api.getRound(game.gameId);

    await expectGameError(api.reportBadLocation(game.gameId, 1), 'no_locations');
    expect(await api.getRound(game.gameId)).toEqual(lastGood);
    for (let i = 0; i < 10; i += 1) {
      const round = await api.getRound(game.gameId);
      if (i > 0) targets.push(JSON.stringify(round.target));
      await api.submitGuess(game.gameId, round.roundNo, null);
    }
    expect(new Set(targets).size).toBe(getMap('waiheke')!.locationCount);
  });

  it('only takes a report for the round being played', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playPerfectRound(api, game.gameId);

    await expectGameError(api.reportBadLocation(game.gameId, 1), 'wrong_round');
    await expectGameError(api.reportBadLocation(game.gameId, 3), 'wrong_round');
    await expectGameError(api.reportBadLocation('missing', 1), 'unknown_game');
  });
});

describe('errors', () => {
  it('rejects a map that does not exist', async () => {
    const { api } = setup();
    await expectGameError(api.startGame('nowhere', DEFAULT_SETTINGS), 'unknown_map');
  });

  it.each([
    ['no rounds', { rounds: 0 }],
    ['eleven rounds', { rounds: 11 }],
    ['half a round', { rounds: 2.5 }],
    ['a 5 s time limit', { timeLimitS: 5 }],
    ['a 601 s time limit', { timeLimitS: 601 }],
    ['a fractional time limit', { timeLimitS: 30.5 }],
    ['an unknown movement', { movement: 'fly' }],
  ])('rejects settings with %s', async (_label, change) => {
    const { api } = setup();
    const settings = { ...DEFAULT_SETTINGS, ...change } as GameSettings;
    await expectGameError(api.startGame('city-centre', settings), 'invalid_settings');
  });

  it.each<GameSettings>([
    { movement: 'move', timeLimitS: null, rounds: 1 },
    { movement: 'nomove', timeLimitS: 10, rounds: 10 },
    { movement: 'nmpz', timeLimitS: 600, rounds: 5 },
  ])('accepts settings at the edges of the rules: %o', async (settings) => {
    const { api } = setup();
    expect((await api.startGame('city-centre', settings)).settings).toEqual(settings);
  });

  it('rejects a guess for a round that is not the one being played', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await api.getRound(game.gameId);

    await expectGameError(api.submitGuess(game.gameId, 2, null), 'wrong_round');
    expect((await api.getRound(game.gameId)).roundNo).toBe(1);
  });

  it('rejects a second guess for the same round and keeps the first', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const first = await playPerfectRound(api, game.gameId);

    await expectGameError(api.submitGuess(game.gameId, 1, null), 'wrong_round');

    const next = await api.getRound(game.gameId);
    expect(next).toMatchObject({ roundNo: 2, totalScore: 5000 });
    await api.submitGuess(game.gameId, 2, null);
    await api.submitGuess(game.gameId, 3, null);
    await api.submitGuess(game.gameId, 4, null);
    await api.submitGuess(game.gameId, 5, null);
    expect((await api.getSummary(game.gameId)).rounds[0]).toEqual(first);
  });

  it('has no round to hand out or to guess once the game is over', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(api, game.gameId);

    await expectGameError(api.getRound(game.gameId), 'game_finished');
    await expectGameError(api.submitGuess(game.gameId, 5, null), 'game_finished');
    await expectGameError(api.reportBadLocation(game.gameId, 5), 'game_finished');
    expect((await api.getSummary(game.gameId)).totalScore).toBe(25000);
  });

  it('has no summary until the game is over', async () => {
    const { api } = setup();
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await expectGameError(api.getSummary(game.gameId), 'game_not_finished');
    await playPerfectRound(api, game.gameId);
    await expectGameError(api.getSummary(game.gameId), 'game_not_finished');
  });

  it('rejects a game it has never seen', async () => {
    const { api } = setup();
    await expectGameError(api.getGame('missing'), 'unknown_game');
    await expectGameError(api.getRound('missing'), 'unknown_game');
    await expectGameError(api.submitGuess('missing', 1, null), 'unknown_game');
    await expectGameError(api.getSummary('missing'), 'unknown_game');
  });
});

describe('saved games', () => {
  it('resumes on a second instance over the same storage', async () => {
    const { storage } = fakeStorage();
    const first = setup({ storage });
    const game = await first.api.startGame('city-centre', DEFAULT_SETTINGS);
    await playPerfectRound(first.api, game.gameId);
    await playPerfectRound(first.api, game.gameId);

    const second = setup({ storage, seed: 'another visit' });

    expect(await second.api.getGame(game.gameId)).toEqual({ ...game, status: 'active' });
    expect(await second.api.getRound(game.gameId)).toMatchObject({ roundNo: 3, totalScore: 10000 });
  });

  it('keeps a running timer across instances', async () => {
    const { storage } = fakeStorage();
    const first = setup({ storage });
    const game = await first.api.startGame('city-centre', { ...DEFAULT_SETTINGS, timeLimitS: 30 });
    const round = await first.api.getRound(game.gameId);

    const second = setup({ storage });
    second.clock.now = T0 + 20_000;

    expect(await second.api.getRound(game.gameId)).toEqual(round);
  });

  it('shows a finished game and its summary on a second instance', async () => {
    const { storage } = fakeStorage();
    const first = setup({ storage });
    const game = await first.api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(first.api, game.gameId);
    const summary = await first.api.getSummary(game.gameId);

    const second = setup({ storage });

    expect((await second.api.getGame(game.gameId)).status).toBe('finished');
    expect(await second.api.getSummary(game.gameId)).toEqual(summary);
  });

  it('sees a game that another instance started later', async () => {
    const { storage } = fakeStorage();
    const first = setup({ storage, seed: 'tab one' });
    const second = setup({ storage, seed: 'tab two' });
    const a = await first.api.startGame('city-centre', DEFAULT_SETTINGS);
    const b = await second.api.startGame('west', DEFAULT_SETTINGS);
    await playPerfectRound(first.api, a.gameId);

    expect((await first.api.getGame(b.gameId)).map.slug).toBe('west');
    expect((await second.api.getRound(a.gameId)).roundNo).toBe(2);
    expect((await second.api.getRound(b.gameId)).roundNo).toBe(1);
  });

  it('saves under the storage key only', async () => {
    const { items, storage } = fakeStorage();
    const { api } = setup({ storage });
    await api.startGame('city-centre', DEFAULT_SETTINGS);

    expect([...items.keys()]).toEqual([STORAGE_KEY]);
    expect(STORAGE_KEY).toBe('pinpoint.games.v1');
  });

  it('keeps only the 20 most recent games', async () => {
    const { api } = setup();
    const ids: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      ids.push((await api.startGame('city-centre', DEFAULT_SETTINGS)).gameId);
    }
    expect(new Set(ids).size).toBe(25);

    for (const id of ids.slice(0, 5)) await expectGameError(api.getGame(id), 'unknown_game');
    for (const id of ids.slice(5)) expect((await api.getGame(id)).gameId).toBe(id);
  });
});

describe('broken storage', () => {
  it.each([
    ['text that is not JSON', '{not json'],
    ['JSON null', 'null'],
    ['a JSON object', '{"games":[]}'],
    ['a list of things that are not games', '[null, 7, "game", {}, {"gameId": "abc"}]'],
  ])('treats %s as empty', async (_label, saved) => {
    const { storage } = fakeStorage(saved);
    const { api } = setup({ storage });

    await expectGameError(api.getGame('abc'), 'unknown_game');
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(api, game.gameId);
    expect((await api.getSummary(game.gameId)).totalScore).toBe(25000);

    const later = setup({ storage });
    expect((await later.api.getGame(game.gameId)).status).toBe('finished');
  });

  it('keeps the good games when one saved game is damaged', async () => {
    const { items, storage } = fakeStorage();
    const { api } = setup({ storage });
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const saved = JSON.parse(items.get(STORAGE_KEY)!) as unknown[];
    items.set(STORAGE_KEY, JSON.stringify([{ gameId: 'damaged', rounds: 'none' }, ...saved]));

    const later = setup({ storage });

    await expectGameError(later.api.getGame('damaged'), 'unknown_game');
    expect((await later.api.getRound(game.gameId)).roundNo).toBe(1);
  });

  it('drops a saved game whose finish time disagrees with its rounds', async () => {
    const { items, storage } = fakeStorage();
    const { api } = setup({ storage });
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(api, game.gameId);
    const saved = JSON.parse(items.get(STORAGE_KEY)!) as { finishedAt: number | null }[];
    expect(saved[0].finishedAt).toBe(T0);
    saved[0].finishedAt = null;
    items.set(STORAGE_KEY, JSON.stringify(saved));

    const later = setup({ storage });

    await expectGameError(later.api.getGame(game.gameId), 'unknown_game');
  });

  it('plays a whole game from memory when saving throws', async () => {
    const setItem = vi.fn(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    const { api } = setup({ storage: { getItem: () => null, setItem } });

    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    const results = await playToTheEnd(api, game.gameId);
    const summary = await api.getSummary(game.gameId);

    expect(setItem).toHaveBeenCalled();
    expect(results.at(-1)).toMatchObject({ roundNo: 5, finished: true, totalScore: 25000 });
    expect(summary.rounds).toEqual(results);
    expect(summary.totalScore).toBe(25000);
  });

  it('plays on from memory when saving starts to throw part-way through a game', async () => {
    const { storage } = fakeStorage();
    let full = false;
    const { api } = setup({
      storage: {
        getItem: (key) => storage.getItem(key),
        setItem: (key, value) => {
          if (full) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          storage.setItem(key, value);
        },
      },
    });
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playPerfectRound(api, game.gameId);

    full = true;
    await playPerfectRound(api, game.gameId);
    await playPerfectRound(api, game.gameId);

    expect(await api.getRound(game.gameId)).toMatchObject({ roundNo: 4, totalScore: 15000 });

    full = false;
    await playPerfectRound(api, game.gameId);
    const resumed = setup({ storage });
    expect(await resumed.api.getRound(game.gameId)).toMatchObject({
      roundNo: 5,
      totalScore: 20000,
    });
  });

  it('plays a whole game from memory when reading and saving both throw', async () => {
    const broken = (): never => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    const { api } = setup({ storage: { getItem: broken, setItem: broken } });

    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(api, game.gameId);

    expect((await api.getSummary(game.gameId)).totalScore).toBe(25000);
  });
});

describe('the exported api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
    window.localStorage.clear();
  });

  it('saves games in the local storage of the browser', async () => {
    vi.resetModules();
    const { api } = await import('./index');

    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);

    expect(window.localStorage.getItem(STORAGE_KEY)).toContain(game.gameId);
    expect((await api.getRound(game.gameId)).roundNo).toBe(1);
  });

  it('loads and plays from memory when reading window.localStorage throws', async () => {
    vi.resetModules();
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    const { api } = await import('./index');
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(api, game.gameId);

    expect((await api.getSummary(game.gameId)).totalScore).toBe(25000);
  });

  it('loads and plays from memory when there is no window.localStorage', async () => {
    vi.resetModules();
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue(undefined as unknown as Storage);

    const { api } = await import('./index');
    const game = await api.startGame('city-centre', DEFAULT_SETTINGS);
    await playToTheEnd(api, game.gameId);

    expect((await api.getSummary(game.gameId)).totalScore).toBe(25000);
  });
});
