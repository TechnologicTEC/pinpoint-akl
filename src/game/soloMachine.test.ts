import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  type GameHandle,
  type GameSummary,
  type GuessResult,
  type RoundInfo,
} from '../lib/types';
import { TEST_MAPS } from '../test/helpers';
import { soloReducer, type SoloEvent, type SoloState } from './soloMachine';

const game: GameHandle = { gameId: 'g-1', map: TEST_MAPS[0], settings: DEFAULT_SETTINGS };
const round: RoundInfo = {
  roundNo: 1,
  totalRounds: 5,
  target: { lat: -36.85, lng: 174.76 },
  heading: 90,
  startedAt: '2027-01-01T00:00:00.000Z',
  deadline: null,
  totalScore: 0,
};
const nextRound: RoundInfo = { ...round, roundNo: 2, totalScore: 3200 };
const guess = { lat: -36.9, lng: 174.8 };
const result: GuessResult = {
  roundNo: 1,
  actual: { lat: -36.85, lng: 174.76 },
  guess,
  distanceM: 6600,
  score: 3200,
  totalScore: 3200,
  finished: false,
};
const summary: GameSummary = {
  ...game,
  totalScore: 3200,
  rounds: [result],
  finishedAt: '2027-01-01T00:05:00.000Z',
};

const states = {
  loading: { phase: 'loading' },
  guessing: { phase: 'guessing', game, round, guess: null, panoReady: false, submitting: false },
  submitting: { phase: 'guessing', game, round, guess, panoReady: true, submitting: true },
  result: { phase: 'result', game, result },
  elsewhere: { phase: 'elsewhere', game },
  summary: { phase: 'summary', summary },
  error: { phase: 'error', code: 'unexpected', message: 'Something broke.' },
} satisfies Record<string, SoloState>;

const events = {
  ROUND_LOADED: { type: 'ROUND_LOADED', game, round: nextRound },
  PANO_READY: { type: 'PANO_READY' },
  GUESS_MOVED: { type: 'GUESS_MOVED', guess },
  SUBMIT_STARTED: { type: 'SUBMIT_STARTED' },
  RESULT: { type: 'RESULT', result },
  ANSWERED_ELSEWHERE: { type: 'ANSWERED_ELSEWHERE' },
  SUMMARY_LOADED: { type: 'SUMMARY_LOADED', summary },
  FAILED: { type: 'FAILED', code: 'unknown_game', message: 'Game not found.' },
} satisfies Record<string, SoloEvent>;

describe('soloReducer', () => {
  it('starts guessing with nothing placed when the round loads', () => {
    expect(soloReducer(states.loading, { type: 'ROUND_LOADED', game, round })).toEqual({
      phase: 'guessing',
      game,
      round,
      guess: null,
      panoReady: false,
      submitting: false,
    });
  });

  it('notes that the panorama is showing', () => {
    expect(soloReducer(states.guessing, events.PANO_READY)).toEqual({
      ...states.guessing,
      panoReady: true,
    });
  });

  it('moves the guess', () => {
    const placed = soloReducer(states.guessing, events.GUESS_MOVED);
    expect(placed).toEqual({ ...states.guessing, guess });

    const moved = { lat: -36.7, lng: 174.6 };
    expect(soloReducer(placed, { type: 'GUESS_MOVED', guess: moved })).toEqual({
      ...states.guessing,
      guess: moved,
    });
  });

  it('holds the guess still while it is being submitted', () => {
    const late: SoloEvent = { type: 'GUESS_MOVED', guess: { lat: -36.7, lng: 174.6 } };
    expect(soloReducer(states.submitting, late)).toBe(states.submitting);
  });

  it('starts a submission once', () => {
    const submitting = soloReducer(states.guessing, events.SUBMIT_STARTED);
    expect(submitting).toEqual({ ...states.guessing, submitting: true });
    expect(soloReducer(submitting, events.SUBMIT_STARTED)).toBe(submitting);
  });

  it('shows the result, then the next round', () => {
    const shown = soloReducer(states.submitting, events.RESULT);
    expect(shown).toEqual({ phase: 'result', game, result });
    expect(soloReducer(shown, events.ROUND_LOADED)).toEqual({
      phase: 'guessing',
      game,
      round: nextRound,
      guess: null,
      panoReady: false,
      submitting: false,
    });
  });

  it('waits when the round turns out to be answered elsewhere, until the game is loaded', () => {
    const waiting = soloReducer(states.submitting, events.ANSWERED_ELSEWHERE);
    expect(waiting).toEqual({ phase: 'elsewhere', game });
    expect(soloReducer(waiting, events.ROUND_LOADED)).toMatchObject({
      phase: 'guessing',
      round: nextRound,
    });
    expect(soloReducer(waiting, events.SUMMARY_LOADED)).toEqual({ phase: 'summary', summary });
  });

  it('starts the round afresh when its location is replaced', () => {
    const replacement = { ...round, target: { lat: -36.8, lng: 174.7 } };
    expect(
      soloReducer(states.submitting, { type: 'ROUND_LOADED', game, round: replacement }),
    ).toEqual({ ...states.guessing, round: replacement });
  });

  it.each(['loading', 'submitting', 'result'] as const)('shows the summary from %s', (phase) => {
    expect(soloReducer(states[phase], events.SUMMARY_LOADED)).toEqual({
      phase: 'summary',
      summary,
    });
  });

  it.each(Object.keys(states) as (keyof typeof states)[])('fails from %s with the code', (name) => {
    expect(soloReducer(states[name], events.FAILED)).toEqual({
      phase: 'error',
      code: 'unknown_game',
      message: 'Game not found.',
    });
  });

  it.each<[keyof typeof states, (keyof typeof events)[]]>([
    ['loading', ['PANO_READY', 'GUESS_MOVED', 'SUBMIT_STARTED', 'RESULT', 'ANSWERED_ELSEWHERE']],
    ['submitting', ['PANO_READY']], // it is showing already
    ['result', ['PANO_READY', 'GUESS_MOVED', 'SUBMIT_STARTED', 'RESULT', 'ANSWERED_ELSEWHERE']],
    ['elsewhere', ['PANO_READY', 'GUESS_MOVED', 'SUBMIT_STARTED', 'RESULT', 'ANSWERED_ELSEWHERE']],
    [
      'summary',
      [
        'ROUND_LOADED',
        'PANO_READY',
        'GUESS_MOVED',
        'SUBMIT_STARTED',
        'RESULT',
        'ANSWERED_ELSEWHERE',
        'SUMMARY_LOADED',
      ],
    ],
    [
      'error',
      [
        'ROUND_LOADED',
        'PANO_READY',
        'GUESS_MOVED',
        'SUBMIT_STARTED',
        'RESULT',
        'ANSWERED_ELSEWHERE',
        'SUMMARY_LOADED',
      ],
    ],
  ])('returns the same state in %s for events that do not apply', (name, ignored) => {
    for (const type of ignored) {
      expect(soloReducer(states[name], events[type]), type).toBe(states[name]);
    }
  });
});
