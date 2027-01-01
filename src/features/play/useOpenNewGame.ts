import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { GameError, type GameHandle } from '../../lib/types';

type FailureMessages = {
  /** The map has nowhere to play. */
  noLocations: string;
  /** Anything else. */
  other: string;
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
      const noLocations = reason instanceof GameError && reason.code === 'no_locations';
      setError(noLocations ? messages.noLocations : messages.other);
    });
  }

  return { start, starting, error };
}
