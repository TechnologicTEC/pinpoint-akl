import { useApi } from '../../api/context';
import type { GameSettings } from '../../lib/types';
import { useOpenNewGame } from './useOpenNewGame';

/** The map a game starts on when the player has not chosen one. */
export const DEFAULT_MAP_SLUG = 'auckland';

/** Starts a solo game, or the game of a challenge, and opens it. */
export function useStartGame() {
  const api = useApi();
  return useOpenNewGame(
    (mapSlug: string, settings: GameSettings, challengeSlug?: string) =>
      api.startGame(mapSlug, settings, challengeSlug),
    {
      noLocations: 'The game didn’t start: that map has no locations yet. Choose another map.',
      other: 'The game didn’t start. Try again.',
    },
  );
}
