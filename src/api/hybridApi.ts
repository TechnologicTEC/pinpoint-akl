import { getMap } from '../data/maps';
import { createServerLink, type ServerLink } from '../online/serverLink';
import { GameError, type GameApi, type GameErrorCode, type MapInfo } from '../lib/types';

// Server game ids are UUIDs; the local backend's are 10 letters and digits.
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Why the server may fail to start a game that the local backend can still deal.
const FALLBACK_CODES: readonly GameErrorCode[] = [
  'server_unavailable',
  'no_locations',
  'unknown_map',
  'rate_limited',
  'server_full',
];

// How long new games and the list of maps come straight from the local backend after the server could
// not be reached, unless it answers something first.
const RETRY_AFTER_MS = 60_000;

const offline = (map: MapInfo): MapInfo => ({ ...map, online: false });

/**
 * The server's games where it can deal them and the local backend's where it cannot, so that
 * a solo game can always be played. A challenge is only ever the server's, and so is a community map.
 */
export function createHybridApi({
  server,
  local,
  now = Date.now,
  link = createServerLink(),
}: {
  server: GameApi;
  local: GameApi;
  now?: () => number; // epoch ms
  link?: ServerLink; // told when the server is lost, so that the site can say so
}): GameApi {
  let serverDownUntil = 0;
  link.subscribe((answering) => {
    serverDownUntil = answering ? 0 : now() + RETRY_AFTER_MS;
  });

  const ownerOf = (gameId: string) => (UUID.test(gameId) ? server : local);

  return {
    async listMaps() {
      const localMaps = await local.listMaps();
      if (now() < serverDownUntil) return localMaps.map(offline);
      try {
        const serverMaps = await server.listMaps();
        return localMaps.map(
          (map) =>
            serverMaps.find((candidate) => candidate.slug === map.slug && candidate.online) ??
            offline(map),
        );
      } catch (error) {
        if (!(error instanceof GameError) || error.code !== 'server_unavailable') throw error;
        link.report(false);
        return localMaps.map(offline);
      }
    },

    async startGame(mapSlug, settings, challengeSlug) {
      if (challengeSlug !== undefined) return server.startGame(mapSlug, settings, challengeSlug);
      const official = getMap(mapSlug) !== undefined;
      if (official && now() < serverDownUntil) return local.startGame(mapSlug, settings);
      try {
        return await server.startGame(mapSlug, settings);
      } catch (error) {
        if (!(error instanceof GameError)) throw error;
        if (error.code === 'server_unavailable') link.report(false);
        if (!official || !FALLBACK_CODES.includes(error.code)) throw error;
        return local.startGame(mapSlug, settings);
      }
    },

    getGame: (gameId) => ownerOf(gameId).getGame(gameId),
    getRound: (gameId) => ownerOf(gameId).getRound(gameId),
    submitGuess: (gameId, roundNo, guess) => ownerOf(gameId).submitGuess(gameId, roundNo, guess),
    reportBadLocation: (gameId, roundNo) => ownerOf(gameId).reportBadLocation(gameId, roundNo),
    getSummary: (gameId) => ownerOf(gameId).getSummary(gameId),
  };
}
