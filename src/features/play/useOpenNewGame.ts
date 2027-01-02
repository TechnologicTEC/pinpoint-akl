import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { GameError, type GameErrorCode, type GameHandle } from '../../lib/types';

type FailureMessages = {
  /** The map has nowhere to play. */
  noLocations: string;
  /** Anything else. */
  other: string;
};

/** What the server says no to in the same words for every kind of game. */
const REFUSALS: Partial<Record<GameErrorCode, string>> = {
  rate_limited: 'That’s a lot of games for one day. Try again tomorrow.',
  server_full:
    'The game server is full right now. You can still play a solo game on an official map.',
  unknown_map: 'That map can’t be played any more. Choose another one.',
};

/**
 * Creates a game with `create` and opens its screen. While one is being created further
 * calls are ignored, so a double press cannot start two games. A game that is
 * created after the caller has gone from the screen is not opened.
 */
export function useOpenNewGame<Args extends unknown[]>(
  create: (...args: Args) => Promise<GameHandle>,
  messages: FailureMessages,
) {
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function start(...args: Args) {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    setError(null);
    (async () => {
      const { gameId } = await create(...args);
      if (mounted.current) await navigate(`/game/${gameId}`);
    })().catch((reason: unknown) => {
      inFlight.current = false;
      setStarting(false);
      const code = reason instanceof GameError ? reason.code : undefined;
      if (code === 'no_locations') setError(messages.noLocations);
      else setError((code && REFUSALS[code]) ?? messages.other);
    });
  }

  return { start, starting, error };
}
