import { GameError, type GameApi } from '../lib/types';

const notWired = (): Promise<never> =>
  Promise.reject(new GameError('unknown_game', 'backend not wired yet'));

// Placeholder until the local backend lands.
export const api: GameApi = {
  listMaps: notWired,
  startGame: notWired,
  getGame: notWired,
  getRound: notWired,
  submitGuess: notWired,
  reportBadLocation: notWired,
  getSummary: notWired,
};
