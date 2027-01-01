import { useEffect, useReducer, useRef } from 'react';
import { useApi } from '../../api/context';
import { GameError, PanoError, type GameMode, type LatLng } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import type { SoloState } from '../soloMachine';
import { failureFor, isGameError, loadGame, PROVIDER_DOWN_MESSAGE } from '../useSoloGame';
import { streakReducer, type StreakEvent, type StreakState } from './streakMachine';

type Opened = Extract<SoloState, { phase: 'guessing' | 'summary' }>;

/** The streak game `solo` has just opened. Null while it loads one, or on any other kind of game. */
function openedStreak(solo: SoloState): Opened | null {
  if (solo.phase !== 'guessing' && solo.phase !== 'summary') return null;
  const mode: GameMode | undefined = solo.phase === 'guessing' ? solo.game.mode : solo.summary.mode;
  return mode === 'streak' ? solo : null;
}

function openingState(opened: Opened): StreakState {
  return streakReducer(
    { phase: 'loading' },
    opened.phase === 'guessing'
      ? { type: 'ROUND_LOADED', game: opened.game, round: opened.round }
      : { type: 'SUMMARY_LOADED', summary: opened.summary },
  );
}

// The panorama reports once that its provider is down, whatever the screen is showing by then. No
// later street can be seen either, in this game or the next, so the session remembers it.
type Session = { opened: Opened | null; state: StreakState; providerDown: boolean };
type SessionAction = StreakEvent | { type: 'OPENED'; opened: Opened } | { type: 'PROVIDER_DOWN' };

function sessionReducer(session: Session, action: SessionAction): Session {
  let { opened, state, providerDown } = session;
  if (action.type === 'OPENED') {
    opened = action.opened;
    state = openingState(opened);
  } else if (action.type === 'PROVIDER_DOWN') {
    providerDown = true;
  } else {
    state = streakReducer(state, action);
  }
  if (providerDown) {
    state = streakReducer(state, { type: 'STREET_VIEW_DOWN', message: PROVIDER_DOWN_MESSAGE });
  }
  return { opened, state, providerDown };
}

/**
 * Plays the game `gameId` when it is a Suburb Streak game, and gives null when it is not. What kind
 * of game it is only shows once it is loaded, so `useSoloGame` opens every game, and this takes a
 * streak game over from there.
 */
export function useStreakGame(gameId: string, solo: SoloState) {
  const api = useApi();
  const online = useOnline();
  const [session, dispatch] = useReducer(sessionReducer, {
    opened: null,
    state: { phase: 'loading' },
    providerDown: false,
  });
  const opened = openedStreak(solo);
  if (opened && opened !== session.opened) dispatch({ type: 'OPENED', opened });
  const { state } = session;

  // One request at a time. An answer for a game the player has moved on from is dropped.
  const inFlight = useRef<object | null>(null);
  useEffect(
    () => () => {
      inFlight.current = null;
    },
    [gameId],
  );

  function request(ask: () => Promise<StreakEvent>) {
    const ticket = {};
    inFlight.current = ticket;
    ask()
      .catch((error: unknown): Promise<StreakEvent> | StreakEvent => {
        // The round was answered, or the game finished, in another tab.
        if (isGameError(error, 'wrong_round', 'game_finished')) return loadGame(api, gameId);
        throw error;
      })
      .catch((error: unknown) => failureFor(error, gameId))
      .then((event) => {
        if (inFlight.current !== ticket) return;
        inFlight.current = null;
        dispatch(event);
        if (event.type === 'RESULT' && event.result.finished) sumUp();
      });
  }

  /** Fetches the XP and the badges of the game that has just ended. */
  function sumUp() {
    online.refreshProfile();
    request(() =>
      api.getSummary(gameId).then(
        (summary) => ({ type: 'SUMMARY_LOADED', summary }),
        () => ({ type: 'SUMMARY_FAILED' }),
      ),
    );
  }

  function moveGuess(guess: LatLng) {
    dispatch({ type: 'GUESS_MOVED', guess });
  }

  function submit() {
    if (state.phase !== 'guessing' || !state.guess || inFlight.current) return;
    if (online.status !== 'online') return;
    const { guess, round } = state;
    const server = online.api;
    // Read before the guess is sent, as the guess can end the game and raise the best streak.
    const previousBest = state.previousBest ?? online.profile.bestStreak;
    dispatch({ type: 'SUBMIT_STARTED' });
    request(async () => ({
      type: 'RESULT',
      result: await server.submitStreakGuess(gameId, round.roundNo, guess),
      previousBest,
    }));
  }

  /** Goes on to the next street after a right answer. */
  function next() {
    if (state.phase !== 'answered' || inFlight.current) return;
    request(() => loadGame(api, gameId));
  }

  function panoReady() {
    dispatch({ type: 'PANO_READY' });
  }

  function panoFailed(error: Error) {
    if (!(error instanceof PanoError) || error.kind !== 'not_found') {
      dispatch({ type: 'PROVIDER_DOWN' });
      return;
    }
    if (state.phase !== 'guessing' || state.noStreet || inFlight.current) return;
    const { game, round } = state;
    request(async () => {
      try {
        return {
          type: 'ROUND_LOADED',
          game,
          round: await api.reportBadLocation(gameId, round.roundNo),
        };
      } catch (reason) {
        // The server allows a few swaps in a game, and a map can run out of streets. The round
        // still stands, so it can still be answered.
        if (isGameError(reason, 'rate_limited', 'no_locations')) return { type: 'NO_STREET' };
        throw reason;
      }
    });
  }

  if (!opened) return null;
  return {
    state: whileConnected(state, online.status, gameId),
    moveGuess,
    submit,
    next,
    panoReady,
    panoFailed,
  };
}

/** A street is only worth showing once there is a server to send the guess to. */
function whileConnected(
  state: StreakState,
  status: ReturnType<typeof useOnline>['status'],
  gameId: string,
): StreakState {
  if (state.phase !== 'guessing' || status === 'online') return state;
  if (status === 'connecting') return { phase: 'loading' };
  const { code, message } = failureFor(new GameError('server_unavailable'), gameId);
  return { phase: 'error', code, message };
}
