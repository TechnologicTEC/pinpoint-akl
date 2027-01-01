import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { GameError } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';

function failureMessage(error: unknown): string {
  if (error instanceof GameError && error.code === 'no_locations') {
    return 'The streak didn’t start: that map has no streets ready. Choose another map.';
  }
  return 'The streak didn’t start. Try again.';
}

/** `useStartGame` for Suburb Streak: creates one game, however often it is asked, and opens it. */
export function useStartStreak() {
  const online = useOnline();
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

  function start(mapSlug: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(true);
    setError(null);
    (async () => {
      if (online.status !== 'online') throw new GameError('server_unavailable');
      const { gameId } = await online.api.startStreak(mapSlug);
      if (mounted.current) await navigate(`/game/${gameId}`);
    })().catch((reason: unknown) => {
      inFlight.current = false;
      setStarting(false);
      setError(failureMessage(reason));
    });
  }

  return { start, starting, error };
}
