import { UUID } from '../api/hybridApi';
import type { OnlineApi } from '../lib/onlineTypes';
import { GameError, type GameApi, type RoundInfo } from '../lib/types';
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

    getProfile: async (id) => {
      // The server would fail at it, where of an id that nobody has it says this.
      if (id !== undefined && !UUID.test(id)) throw new GameError('not_allowed');
      return client.rpc('get_profile', { p_id: id ?? null });
    },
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

    explorerProgress: () => client.rpc('explorer_progress'),

    browseMaps: (sort, page) => client.rpc('browse_maps', { p_sort: sort, p_page: page }),
    myMaps: () => client.rpc('my_maps'),
    getMap: (slug) => client.rpc('get_map', { p_slug: slug }),
    createMap: (name, description) =>
      client.rpc('create_map', { p_name: name, p_description: description }),
    updateMap: (slug, name, description) =>
      client.rpc('update_map', { p_slug: slug, p_name: name, p_description: description }),
    getMapDraft: (slug) => client.rpc('get_map_draft', { p_slug: slug }),
    addMapPlace: (slug, at, panoId) =>
      client.rpc('add_map_place', {
        p_slug: slug,
        p_lat: at.lat,
        p_lng: at.lng,
        p_pano_id: panoId,
      }),
    removeMapPlace: (slug, placeId) =>
      client.rpc('remove_map_place', { p_slug: slug, p_place_id: placeId }),
    publishMap: (slug, published) =>
      client.rpc('publish_map', { p_slug: slug, p_published: published }),
    deleteMap: async (slug) => {
      await client.rpc('delete_map', { p_slug: slug });
    },
    likeMap: (slug, liked) => client.rpc('like_map', { p_slug: slug, p_liked: liked }),

    rankedEnqueue: () => client.rpc('ranked_enqueue'),
    rankedStatus: () => client.rpc('ranked_status'),
    rankedCancel: () => client.rpc('ranked_cancel'),
    rankedBoard: () => client.rpc('ranked_board'),

    friendRequest: (nickname) => client.rpc('friend_request', { p_nickname: nickname }),
    friendAnswer: (playerId, accept) =>
      client.rpc('friend_answer', { p_player_id: playerId, p_accept: accept }),
    friendRemove: (playerId) => client.rpc('friend_remove', { p_player_id: playerId }),
    getFriends: () => client.rpc('get_friends'),
    friendInvite: async (playerId) => {
      await client.rpc('friend_invite', { p_player_id: playerId });
    },
    getInbox: () => client.rpc('get_inbox'),
    dismissInvite: (code) => client.rpc('dismiss_invite', { p_code: code }),
  };
}
