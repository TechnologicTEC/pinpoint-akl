import type { OnlineApi } from '../lib/onlineTypes';
import type { GameApi, RoundInfo } from '../lib/types';
import { snakeize } from './camelize';
import type { RpcClient } from './client';

/** A round as the server gives it. */
type SentRound = RoundInfo & { serverNow: string };

/**
 * Puts the deadline on this device's clock, which may be minutes out: the time left is the
 * server's, counted from when the answer arrives.
 */
function onThisClock({ serverNow, ...round }: SentRound): RoundInfo {
  if (round.deadline === null) return round;
  const leftMs = Date.parse(round.deadline) - Date.parse(serverNow);
  return { ...round, deadline: new Date(Date.now() + leftMs).toISOString() };
}

/** The games and everything else that lives on the server, one function there for each method. */
export function createSupabaseApi(client: RpcClient): GameApi & OnlineApi {
  const reportBadLocation: GameApi['reportBadLocation'] = async (gameId, roundNo) =>
    onThisClock(
      await client.rpc('report_bad_location', { p_game_id: gameId, p_round_no: roundNo }),
    );

  // An argument that is undefined is left out of what is sent, and the server's default applies.
  return {
    listMaps: () => client.rpc('list_maps'),
    startGame: (mapSlug, settings, challengeSlug) =>
      client.rpc('start_game', {
        p_map_slug: mapSlug,
        p_settings: snakeize(settings),
        p_challenge_slug: challengeSlug ?? null,
      }),
    getGame: (gameId) => client.rpc('get_game', { p_game_id: gameId }),
    // A location rejected after it was dealt has no panorama any more: ask for another at once.
    getRound: async (gameId) => {
      const round = await client.rpc<SentRound>('get_round', { p_game_id: gameId });
      const known = 'panoId' in round.target && Boolean(round.target.panoId);
      return known ? onThisClock(round) : reportBadLocation(gameId, round.roundNo);
    },
    submitGuess: (gameId, roundNo, guess) =>
      client.rpc('submit_guess', {
        p_game_id: gameId,
        p_round_no: roundNo,
        p_lat: guess?.lat ?? null,
        p_lng: guess?.lng ?? null,
      }),
    reportBadLocation,
    getSummary: (gameId) => client.rpc('get_summary', { p_game_id: gameId }),

    getProfile: (id) => client.rpc('get_profile', { p_id: id ?? null }),
    setNickname: (nickname) => client.rpc('set_nickname', { p_nickname: nickname }),
    myGames: (limit) => client.rpc('my_games', { p_limit: limit }),
    leaderboard: (mapSlug, movement, period) =>
      client.rpc('leaderboard', { p_map_slug: mapSlug, p_movement: movement, p_period: period }),
    getDaily: () => client.rpc('get_daily'),
    createChallenge: (mapSlug, settings) =>
      client.rpc('create_challenge', { p_map_slug: mapSlug, p_settings: snakeize(settings) }),
    getChallenge: (slug) => client.rpc('get_challenge', { p_slug: slug }),
    challengeResults: (slug) => client.rpc('challenge_results', { p_slug: slug }),
    startStreak: (mapSlug) => client.rpc('start_streak', { p_map_slug: mapSlug }),
    submitStreakGuess: (gameId, roundNo, guess) =>
      client.rpc('submit_streak_guess', {
        p_game_id: gameId,
        p_round_no: roundNo,
        p_lat: guess.lat,
        p_lng: guess.lng,
      }),
    claimAdmin: async (code) => {
      await client.rpc('claim_admin', { p_code: code });
    },
    adminStatus: () => client.rpc('admin_status'),
    adminLoadSuburbs: (features) =>
      client.rpc('admin_load_suburbs', { p_features: snakeize(features) }),
    adminSaveChecked: (rows) => client.rpc('admin_save_checked', { p_rows: snakeize(rows) }),
    adminRecheck: (rows) => client.rpc('admin_recheck', { p_rows: snakeize(rows) }),
  };
}
