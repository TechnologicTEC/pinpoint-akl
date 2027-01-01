import { GameError } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { useOpenNewGame } from '../play/useOpenNewGame';

/** Starts a Suburb Streak game and opens it. */
export function useStartStreak() {
  const online = useOnline();
  return useOpenNewGame(
    async (mapSlug: string) => {
      if (online.status !== 'online') throw new GameError('server_unavailable');
      return online.api.startStreak(mapSlug);
    },
    {
      noLocations: 'The streak didn’t start: that map has no streets ready. Choose another map.',
      other: 'The streak didn’t start. Try again.',
    },
  );
}
