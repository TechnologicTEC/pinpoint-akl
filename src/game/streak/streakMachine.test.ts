import { describe, expect, it } from 'vitest';
import type { StreakResult } from '../../lib/onlineTypes';
import type { GameHandle, GameSummary, RoundInfo } from '../../lib/types';
import { TEST_MAPS } from '../../test/helpers';
import { streakReducer, type StreakEvent, type StreakState } from './streakMachine';

const game: GameHandle = {
  gameId: 'g-1',
  map: TEST_MAPS[0],
  settings: { movement: 'move', timeLimitS: null, rounds: 0 },
  mode: 'streak',
};
const round: RoundInfo = {
  roundNo: 1,
  totalRounds: 0,
  target: { panoId: 'street-1' },
  heading: 90,
  startedAt: '2027-01-01T00:00:00.000Z',
  deadline: null,
  totalScore: 0,
};
const nextRound: RoundInfo = { ...round, roundNo: 2, target: { panoId: 'street-2' } };
const guess = { lat: -36.9, lng: 174.8 };
const right: StreakResult = {
  roundNo: 1,
  correct: true,
  actual: { lat: -36.85, lng: 174.74 },
  guess,
  actualSuburb: { id: 'ponsonby', name: 'Ponsonby', paths: [] },
  guessSuburb: { id: 'ponsonby', name: 'Ponsonby' },
  streak: 1,
  finished: false,
  bestStreak: 4,
};
const wrong: StreakResult = {
  ...right,
  correct: false,
  guessSuburb: null,
  streak: 3,
  finished: true,
};
const summary: GameSummary = {
  ...game,
  totalScore: 0,
  rounds: [],
  finishedAt: '2027-01-01T00:05:00.000Z',
  xpGained: 75,
  newBadges: [],
  streak: 3,
};

const guessing = {
  phase: 'guessing',
  game,
  round,
  guess: null,
  panoReady: false,
  noStreet: false,
  submitting: false,
  previousBest: null,
} satisfies StreakState;

const states = {
  loading: { phase: 'loading' },
  guessing,
  noStreet: { ...guessing, noStreet: true },
  submitting: { ...guessing, guess, panoReady: true, submitting: true },
  answered: { phase: 'answered', game, result: right },
  ending: {
    phase: 'ending',
    game,
    result: wrong,
    previousBest: 2,
    streak: 3,
    summary: null,
    summaryFailed: false,
  },
  error: { phase: 'error', code: 'unexpected', message: 'Something broke.' },
} satisfies Record<string, StreakState>;

const events = {
  ROUND_LOADED: { type: 'ROUND_LOADED', game, round: nextRound },
  PANO_READY: { type: 'PANO_READY' },
  NO_STREET: { type: 'NO_STREET' },
  GUESS_MOVED: { type: 'GUESS_MOVED', guess },
  SUBMIT_STARTED: { type: 'SUBMIT_STARTED' },
  RESULT: { type: 'RESULT', result: right, previousBest: 2 },
  SUMMARY_LOADED: { type: 'SUMMARY_LOADED', summary },
  SUMMARY_FAILED: { type: 'SUMMARY_FAILED' },
  STREET_VIEW_DOWN: { type: 'STREET_VIEW_DOWN', message: 'Street View is down.' },
  FAILED: { type: 'FAILED', code: 'unknown_game', message: 'Game not found.' },
} satisfies Record<string, StreakEvent>;

describe('streakReducer', () => {
  it.each(['loading', 'guessing', 'noStreet', 'submitting'] as const)(
    'starts a loaded round afresh from %s',
    (from) => {
      expect(streakReducer(states[from], events.ROUND_LOADED)).toEqual({
        ...guessing,
        round: nextRound,
      });
    },
  );

  it('takes the best streak from before the game from an answer on to every later round', () => {
    const second = streakReducer(states.answered, events.ROUND_LOADED);
    expect(second).toEqual({ ...guessing, round: nextRound, previousBest: 4 });
    expect(streakReducer(second, events.ROUND_LOADED)).toEqual(second); // another street for it
  });

  it('notes that the street is showing', () => {
    expect(streakReducer(states.guessing, events.PANO_READY)).toEqual({
      ...guessing,
      panoReady: true,
    });
  });

  it('notes that there is no street to show, and keeps the pin', () => {
    expect(streakReducer({ ...guessing, guess }, events.NO_STREET)).toEqual({
      ...guessing,
      guess,
      noStreet: true,
    });
  });

  it('moves the pin until the guess is sent', () => {
    expect(streakReducer(states.noStreet, events.GUESS_MOVED)).toMatchObject({ guess });
    const elsewhere = { type: 'GUESS_MOVED', guess: { lat: -37, lng: 175 } } as const;
    expect(streakReducer(states.submitting, elsewhere)).toBe(states.submitting);
  });

  it('sends a guess once, and only with a pin', () => {
    expect(streakReducer({ ...guessing, guess }, events.SUBMIT_STARTED)).toMatchObject({
      submitting: true,
    });
    expect(streakReducer(states.guessing, events.SUBMIT_STARTED)).toBe(states.guessing);
    expect(streakReducer(states.submitting, events.SUBMIT_STARTED)).toBe(states.submitting);
  });

  it('shows a right answer with the next street still to come', () => {
    expect(streakReducer(states.submitting, events.RESULT)).toEqual(states.answered);
  });

  it('ends with a wrong answer', () => {
    const event = { type: 'RESULT', result: wrong, previousBest: 2 } as const;
    expect(streakReducer(states.submitting, event)).toEqual(states.ending);
  });

  it('ends with a right answer when there is no street left to deal', () => {
    const last = { ...right, finished: true };
    expect(streakReducer(states.submitting, { ...events.RESULT, result: last })).toEqual({
      ...states.ending,
      result: last,
      streak: 1,
    });
  });

  it('adds the summary to the ending', () => {
    expect(streakReducer(states.ending, events.SUMMARY_LOADED)).toEqual({
      ...states.ending,
      summary,
    });
  });

  it('keeps the ending when its summary does not load', () => {
    expect(streakReducer(states.ending, events.SUMMARY_FAILED)).toEqual({
      ...states.ending,
      summaryFailed: true,
    });
  });

  it.each(['loading', 'guessing', 'submitting', 'answered'] as const)(
    'ends from %s with only the summary of a game finished earlier',
    (from) => {
      expect(streakReducer(states[from], events.SUMMARY_LOADED)).toEqual({
        phase: 'ending',
        game: summary,
        result: null,
        previousBest: null,
        streak: 3,
        summary,
        summaryFailed: false,
      });
    },
  );

  it('stops a round that Street View can no longer show', () => {
    expect(streakReducer(states.guessing, events.STREET_VIEW_DOWN)).toEqual({
      phase: 'error',
      code: 'unexpected',
      message: 'Street View is down.',
    });
  });

  it.each(['loading', 'noStreet', 'submitting', 'answered', 'ending', 'error'] as const)(
    'carries on without Street View in %s',
    (from) => {
      expect(streakReducer(states[from], events.STREET_VIEW_DOWN)).toBe(states[from]);
    },
  );

  it('fails from any phase', () => {
    for (const state of Object.values(states)) {
      expect(streakReducer(state, events.FAILED)).toEqual({
        phase: 'error',
        code: 'unknown_game',
        message: 'Game not found.',
      });
    }
  });

  it.each([
    ['loading', ['PANO_READY', 'NO_STREET', 'GUESS_MOVED', 'SUBMIT_STARTED', 'RESULT']],
    ['guessing', ['SUMMARY_FAILED']],
    ['submitting', ['NO_STREET', 'SUMMARY_FAILED']],
    ['answered', ['PANO_READY', 'NO_STREET', 'GUESS_MOVED', 'SUBMIT_STARTED', 'RESULT']],
    ['ending', ['ROUND_LOADED', 'PANO_READY', 'NO_STREET', 'GUESS_MOVED', 'RESULT']],
    ['error', ['ROUND_LOADED', 'PANO_READY', 'GUESS_MOVED', 'RESULT', 'SUMMARY_LOADED']],
  ] as const)('in %s ignores %j', (from, types) => {
    for (const type of types) {
      expect(streakReducer(states[from], events[type])).toBe(states[from]);
    }
  });
});
