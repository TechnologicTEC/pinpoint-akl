import type {
  GameErrorCode,
  GameHandle,
  GameSummary,
  GuessResult,
  LatLng,
  RoundInfo,
} from '../lib/types';

export type SoloState =
  | { phase: 'loading' }
  | {
      phase: 'guessing';
      game: GameHandle;
      round: RoundInfo;
      guess: LatLng | null;
      panoReady: boolean;
      submitting: boolean;
    }
  | { phase: 'result'; game: GameHandle; result: GuessResult }
  // The round was answered in another tab. Nothing more is fetched until the player asks.
  | { phase: 'elsewhere'; game: GameHandle }
  | { phase: 'summary'; summary: GameSummary }
  | { phase: 'error'; code: GameErrorCode | 'unexpected'; message: string };

export type SoloEvent =
  | { type: 'ROUND_LOADED'; game: GameHandle; round: RoundInfo }
  | { type: 'PANO_READY' }
  | { type: 'GUESS_MOVED'; guess: LatLng }
  | { type: 'SUBMIT_STARTED' }
  | { type: 'RESULT'; result: GuessResult }
  | { type: 'ANSWERED_ELSEWHERE' }
  | { type: 'SUMMARY_LOADED'; summary: GameSummary }
  | { type: 'FAILED'; code: GameErrorCode | 'unexpected'; message: string };

/** One solo game, from loading to summary. An event that does not apply leaves the state as it is. */
export function soloReducer(state: SoloState, event: SoloEvent): SoloState {
  // A summary or an error is the end of a game.
  const over = state.phase === 'summary' || state.phase === 'error';
  const guessing = state.phase === 'guessing' ? state : null;

  switch (event.type) {
    case 'ROUND_LOADED':
      if (over) return state;
      return {
        phase: 'guessing',
        game: event.game,
        round: event.round,
        guess: null,
        panoReady: false,
        submitting: false,
      };
    case 'PANO_READY':
      return guessing && !guessing.panoReady ? { ...guessing, panoReady: true } : state;
    case 'GUESS_MOVED':
      return guessing && !guessing.submitting ? { ...guessing, guess: event.guess } : state;
    case 'SUBMIT_STARTED':
      return guessing && !guessing.submitting ? { ...guessing, submitting: true } : state;
    case 'RESULT':
      return guessing ? { phase: 'result', game: guessing.game, result: event.result } : state;
    case 'ANSWERED_ELSEWHERE':
      return guessing ? { phase: 'elsewhere', game: guessing.game } : state;
    case 'SUMMARY_LOADED':
      return over ? state : { phase: 'summary', summary: event.summary };
    case 'FAILED':
      return { phase: 'error', code: event.code, message: event.message };
  }
}
