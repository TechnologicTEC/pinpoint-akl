import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useApi } from '../api/context';
import { UUID } from '../api/hybridApi';
import { GameError, PanoError, type GameApi, type LatLng } from '../lib/types';
import { soloReducer, type SoloEvent, type SoloState } from './soloMachine';

const MAX_REPLACEMENTS = 3; // how many dead locations one round may swap out

// A lost connection, a blocked script, a used-up quota and a rejected key all look alike from here.
export const PROVIDER_DOWN_MESSAGE =
  'Street View isn’t available right now. Your game is saved: check your connection and reload ' +
  'the page to carry on. If that doesn’t help, try again tomorrow.';
const UNKNOWN_GAME_MESSAGE =
  'This browser has no game at that address. A game stays in the browser it was started in.';
// A UUID is the id of a game on the server, which only its own player may open.
const NOT_YOUR_GAME_MESSAGE =
  'That game belongs to another player or browser, so it can’t be opened here.';
const SERVER_DOWN_MESSAGE =
  'The game server can’t be reached. Your game is saved: reload the page to carry on.';
const NO_STREET_MESSAGE =
  'Street View has nothing to show for this round. Start a new game, or try another map.';
const UNEXPECTED_MESSAGE =
  'Something went wrong. Your game is saved: reload the page to carry on from here.';

type Failure = Extract<SoloEvent, { type: 'FAILED' }>;

const NO_STREET: Failure = { type: 'FAILED', code: 'no_locations', message: NO_STREET_MESSAGE };
const PROVIDER_DOWN: Failure = {
  type: 'FAILED',
  code: 'unexpected',
  message: PROVIDER_DOWN_MESSAGE,
};

function messageFor(code: Failure['code'], gameId: string): string {
  if (code === 'server_unavailable') return SERVER_DOWN_MESSAGE;
  if (code !== 'unknown_game') return UNEXPECTED_MESSAGE;
  return UUID.test(gameId) ? NOT_YOUR_GAME_MESSAGE : UNKNOWN_GAME_MESSAGE;
}

export function failureFor(error: unknown, gameId: string): Failure {
  const code = error instanceof GameError ? error.code : 'unexpected';
  // 'rate_limited': the game has had all the swaps it is allowed.
  if (code === 'no_locations' || code === 'rate_limited') return NO_STREET;
  return { type: 'FAILED', code, message: messageFor(code, gameId) };
}

export const isGameError = (error: unknown, ...codes: GameError['code'][]) =>
  error instanceof GameError && codes.includes(error.code);

/** Where the game stands: the round being played, or the summary once every round is answered. */
export async function loadGame(
  api: GameApi,
  gameId: string,
): Promise<Extract<SoloEvent, { type: 'ROUND_LOADED' | 'SUMMARY_LOADED' }>> {
  const { status, ...game } = await api.getGame(gameId);
  if (status === 'active') {
    try {
      return { type: 'ROUND_LOADED', game, round: await api.getRound(gameId) };
    } catch (error) {
      // Another tab can answer the last round between the two calls.
      if (!isGameError(error, 'game_finished')) throw error;
    }
  }
  return { type: 'SUMMARY_LOADED', summary: await api.getSummary(gameId) };
}

// The state belongs to one game. The screen stays mounted when the address moves on to another,
// so each event carries its game's id: a late answer for the last game changes nothing in the next.
type Session = { gameId: string; state: SoloState };
type SessionAction = { gameId: string; event: SoloEvent | { type: 'OPENED' } };

function openSession(gameId: string): Session {
  return { gameId, state: { phase: 'loading' } };
}

function sessionReducer(session: Session, { gameId, event }: SessionAction): Session {
  if (event.type === 'OPENED') return openSession(gameId);
  if (gameId !== session.gameId) return session;
  const state = soloReducer(session.state, event);
  return state === session.state ? session : { gameId, state };
}

/** Plays the solo game `gameId` through the api. A new id starts over in place. */
export function useSoloGame(gameId: string) {
  const api = useApi();
  const [session, dispatch] = useReducer(sessionReducer, gameId, openSession);
  if (session.gameId !== gameId) dispatch({ gameId, event: { type: 'OPENED' } });
  const { state } = session;

  // One request at a time. A ref rather than state, because two presses can come before a render.
  const inFlight = useRef<object | null>(null);

  // The panorama reports that its provider is down once, whatever the screen is showing by then.
  // No later round can be seen either, so it is remembered for as long as the screen is open.
  const providerDown = useRef(false);

  const request = useCallback(
    (ask: () => Promise<SoloEvent>) => {
      const ticket = {};
      inFlight.current = ticket;
      ask()
        .catch((error: unknown) => failureFor(error, gameId))
        .then((event) => {
          if (inFlight.current !== ticket) return;
          inFlight.current = null;
          const unseen = event.type === 'ROUND_LOADED' && providerDown.current;
          dispatch({ gameId, event: unseen ? PROVIDER_DOWN : event });
        });
    },
    [gameId],
  );

  /**
   * As `request`, for a round that may turn out to have been answered already, in another tab.
   * `onWrongRound` says what follows when the game has gone on to a later round.
   */
  const requestForRound = (
    ask: () => Promise<SoloEvent>,
    onWrongRound: () => Promise<SoloEvent> = () => loadGame(api, gameId),
  ) =>
    request(() =>
      ask().catch((error: unknown) => {
        if (isGameError(error, 'wrong_round')) return onWrongRound();
        if (isGameError(error, 'game_finished')) return loadGame(api, gameId);
        throw error;
      }),
    );

  useEffect(() => {
    request(() => loadGame(api, gameId));
    return () => {
      inFlight.current = null;
    };
  }, [api, gameId, request]);

  function moveGuess(guess: LatLng) {
    dispatch({ gameId, event: { type: 'GUESS_MOVED', guess } });
  }

  /** Submits the placed pin, or no guess when there is none. */
  function sendGuess(onWrongRound?: () => Promise<SoloEvent>) {
    if (state.phase !== 'guessing' || inFlight.current) return;
    const { round, guess } = state;
    dispatch({ gameId, event: { type: 'SUBMIT_STARTED' } });
    requestForRound(
      async () => ({
        type: 'RESULT',
        result: await api.submitGuess(gameId, round.roundNo, guess),
      }),
      onWrongRound,
    );
  }

  /** The player guesses. */
  function submit() {
    sendGuess();
  }

  /**
   * The clock guesses. If another tab has answered the round, the player may well be over there,
   * so the next round is not fetched: that would start its clock unseen.
   */
  function timeUp() {
    sendGuess(async () => ({ type: 'ANSWERED_ELSEWHERE' }));
  }

  /**
   * Goes on to the next round or, after the last one, the summary: from a result, or from a round
   * answered in another tab.
   */
  function next() {
    if ((state.phase !== 'result' && state.phase !== 'elsewhere') || inFlight.current) return;
    request(() => loadGame(api, gameId));
  }

  function panoReady() {
    dispatch({ gameId, event: { type: 'PANO_READY' } });
  }

  const replacements = useRef({ round: '', count: 0 });

  function panoFailed(error: Error) {
    const locationAtFault = error instanceof PanoError && error.kind === 'not_found';
    if (!locationAtFault) providerDown.current = true;

    // A round that is being answered no longer needs its panorama.
    if (state.phase !== 'guessing' || inFlight.current) return;
    const { game, round } = state;

    if (!locationAtFault) {
      dispatch({ gameId, event: PROVIDER_DOWN });
      return;
    }

    const key = `${gameId} ${round.roundNo}`;
    if (replacements.current.round !== key) replacements.current = { round: key, count: 0 };
    if (replacements.current.count === MAX_REPLACEMENTS) {
      dispatch({ gameId, event: NO_STREET });
      return;
    }
    replacements.current.count += 1;
    requestForRound(async () => ({
      type: 'ROUND_LOADED',
      game,
      round: await api.reportBadLocation(gameId, round.roundNo),
    }));
  }

  return { state, moveGuess, submit, timeUp, next, panoReady, panoFailed };
}
