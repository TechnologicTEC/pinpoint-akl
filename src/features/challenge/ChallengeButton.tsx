import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { GameError, type GameSettings, type MapInfo } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { Alert, Button } from '../../ui';

function failureMessage(error: unknown): string {
  if (error instanceof GameError) {
    // The server limits challenges on their own, whatever has been played.
    if (error.code === 'rate_limited') {
      return 'That’s enough challenges for today. Try again tomorrow.';
    }
    if (error.code === 'server_full') {
      return 'The game server is full right now. You can still play a solo game on an official map.';
    }
  }
  return 'The challenge wasn’t made. Try again.';
}

type ChallengeButtonProps = { map: MapInfo; settings: GameSettings; className?: string };

/**
 * Makes a challenge link from a map and settings, and opens its page. Only the server can, so
 * it is not there unless the site is online and so is the map.
 */
export function ChallengeButton({ map, settings, className }: ChallengeButtonProps) {
  const online = useOnline();
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A challenge that is made after the player has gone from the page is not opened.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  if (online.status !== 'online' || !map.online) return null;
  const { api } = online;

  async function create() {
    if (inFlight.current) return;
    inFlight.current = true;
    setMaking(true);
    setError(null);
    try {
      const { slug } = await api.createChallenge(map.slug, settings);
      if (mounted.current) await navigate(`/c/${slug}`);
    } catch (reason) {
      inFlight.current = false;
      setMaking(false);
      setError(failureMessage(reason));
    }
  }

  return (
    <div className={className}>
      <Button
        variant="secondary"
        data-testid="challenge-create"
        className="w-full"
        busy={making}
        onClick={() => void create()}
      >
        {making ? 'Making the link…' : 'Challenge a friend'}
      </Button>
      {error && <Alert className="mt-4">{error}</Alert>}
    </div>
  );
}
