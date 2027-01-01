import type { StreakResult } from '../../lib/onlineTypes';
import type { GameErrorCode, GameHandle, GameSummary, LatLng, RoundInfo } from '../../lib/types';

export type StreakState =
  | { phase: 'loading' }
  | {
      phase: 'guessing';
      game: GameHandle;
      round: RoundInfo;
      guess: LatLng | null;
      panoReady: boolean;
      /** Street View has no picture of this street, and there is no other street to swap in. */
      noStreet: boolean;
      submitting: boolean;
      /** The best streak from before this game, once an answer in it has told. */
      previousBest: number | null;
    }
  // A right answer with another street to come.
  | { phase: 'answered'; game: GameHandle; result: StreakResult }
  // The game is over. There is no result for a game that was finished earlier or in another tab.
  | {
      phase: 'ending';
      game: GameHandle;
      result: StreakResult | null;
      /** The best streak from before this game. Only known along with the result. */
      previousBest: number | null;
      streak: number;
      summary: GameSummary | null;
      summaryFailed: boolean;
    }
  | { phase: 'error'; code: GameErrorCode | 'unexpected'; message: string };

export type StreakEvent =
  | { type: 'ROUND_LOADED'; game: GameHandle; round: RoundInfo }
  | { type: 'PANO_READY' }
  | { type: 'NO_STREET' }
  | { type: 'GUESS_MOVED'; guess: LatLng }
  | { type: 'SUBMIT_STARTED' }
  // `previousBest` is the best streak from before the answer, which may have ended the game.
  | { type: 'RESULT'; result: StreakResult; previousBest: number }
  | { type: 'SUMMARY_LOADED'; summary: GameSummary }
  | { type: 'SUMMARY_FAILED' }
  | { type: 'STREET_VIEW_DOWN'; message: string }
  | { type: 'FAILED'; code: GameErrorCode | 'unexpected'; message: string };

/** The best streak from before this game, as far as its answers so far have told. */
function previousBestIn(state: StreakState): number | null {
  if (state.phase === 'answered') return state.result.bestStreak;
  return state.phase === 'guessing' ? state.previousBest : null;
}

/**
 * One Suburb Streak game, from its first street to its ending. An event that does not apply
 * leaves the state as it is.
 */
export function streakReducer(state: StreakState, event: StreakEvent): StreakState {
  const over = state.phase === 'ending' || state.phase === 'error';
  // The round, while it can still change.
  const open = state.phase === 'guessing' && !state.submitting ? state : null;

  switch (event.type) {
    case 'ROUND_LOADED':
      if (over) return state;
      return {
        phase: 'guessing',
        game: event.game,
        round: event.round,
        guess: null,
        panoReady: false,
        noStreet: false,
        submitting: false,
        previousBest: previousBestIn(state),
      };
    case 'PANO_READY':
      return state.phase === 'guessing' && !state.panoReady ? { ...state, panoReady: true } : state;
    case 'NO_STREET':
      return open ? { ...open, noStreet: true } : state;
    case 'GUESS_MOVED':
      return open ? { ...open, guess: event.guess } : state;
    case 'SUBMIT_STARTED':
      return open?.guess ? { ...open, submitting: true } : state;
    case 'RESULT': {
      if (state.phase !== 'guessing') return state;
      const { game } = state;
      const { result, previousBest } = event;
      if (!result.finished) return { phase: 'answered', game, result };
      const { streak } = result;
      return {
        phase: 'ending',
        game,
        result,
        previousBest,
        streak,
        summary: null,
        summaryFailed: false,
      };
    }
    case 'SUMMARY_LOADED': {
      const { summary } = event;
      if (state.phase === 'error') return state;
      if (state.phase === 'ending') return { ...state, summary, summaryFailed: false };
      return {
        phase: 'ending',
        game: summary,
        result: null,
        previousBest: null,
        streak: summary.streak ?? 0,
        summary,
        summaryFailed: false,
      };
    }
    case 'SUMMARY_FAILED':
      return state.phase === 'ending' ? { ...state, summaryFailed: true } : state;
    case 'STREET_VIEW_DOWN':
      // Only a round that is waiting for its street, or showing it, needs Street View.
      if (!open || open.noStreet) return state;
      return { phase: 'error', code: 'unexpected', message: event.message };
    case 'FAILED':
      return { phase: 'error', code: event.code, message: event.message };
  }
}
