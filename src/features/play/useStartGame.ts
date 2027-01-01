import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../api/context';
import { GameError, type GameSettings } from '../../lib/types';

/** The map a game starts on when the player has not chosen one. */
export const DEFAULT_MAP_SLUG = 'auckland';

function failureMessage(error: unknown): string {
  if (error instanceof GameError && error.code === 'no_locations') {
    return 'The game didn’t start: that map has no locations yet. Choose another map.';
  }
  return 'The game didn’t start. Try again.';
}

/**
 * Creates a game and opens its screen. While one is being created further
 * calls are ignored, so a double press cannot start two games. A game that is
 * created after the caller has gone from the screen is not opened.
 */
export function useStartGame() {
  const api = useApi();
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

  const start = useCallback(
    (mapSlug: string, settings: GameSettings, challengeSlug?: string) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setStarting(true);
      setError(null);
      (async () => {
        const { gameId } = await api.startGame(mapSlug, settings, challengeSlug);
        if (mounted.current) await navigate(`/game/${gameId}`);
      })().catch((reason: unknown) => {
        inFlight.current = false;
        setStarting(false);
        setError(failureMessage(reason));
      });
    },
    [api, navigate],
  );

  return { start, starting, error };
}
