import type { PartyApi } from '../lib/partyTypes';
import { snakeize } from './camelize';
import type { RpcClient } from './client';
import type { LobbyChannels } from './realtime';

/** Lobbies and matches: one function on the server for each method, and channels to listen on. */
export function createPartyApi(client: RpcClient, channels: LobbyChannels): PartyApi {
  return {
    createLobby: (mode, mapSlug, settings) =>
      client.rpc('create_lobby', {
        p_mode: mode,
        p_map_slug: mapSlug,
        p_settings: snakeize(settings),
      }),
    joinLobby: (code) => client.rpc('join_lobby', { p_code: code }),
    leaveLobby: async (lobbyId) => {
      await client.rpc('leave_lobby', { p_lobby_id: lobbyId });
    },
    updateLobby: (lobbyId, mode, mapSlug, settings) =>
      client.rpc('update_lobby', {
        p_lobby_id: lobbyId,
        p_mode: mode,
        p_map_slug: mapSlug,
        p_settings: snakeize(settings),
      }),
    setReady: (lobbyId, ready) => client.rpc('set_ready', { p_lobby_id: lobbyId, p_ready: ready }),
    setTeam: (lobbyId, team) => client.rpc('set_team', { p_lobby_id: lobbyId, p_team: team }),
    startMatch: (lobbyId) => client.rpc('start_match', { p_lobby_id: lobbyId }),
    getState: (lobbyId) => client.rpc('get_lobby_state', { p_lobby_id: lobbyId }),
    guess: (matchId, roundNo, pin) =>
      client.rpc('match_guess', {
        p_match_id: matchId,
        p_round_no: roundNo,
        p_lat: pin.lat,
        p_lng: pin.lng,
      }),
    tick: (matchId) => client.rpc('match_tick', { p_match_id: matchId }),
    reportBad: (matchId, roundNo) =>
      client.rpc('match_report_bad', { p_match_id: matchId, p_round_no: roundNo }),
    reportDown: (matchId) => client.rpc('match_report_down', { p_match_id: matchId }),
    rematch: (lobbyId) => client.rpc('rematch', { p_lobby_id: lobbyId }),
    claimHost: (lobbyId) => client.rpc('claim_host', { p_lobby_id: lobbyId }),
    react: async (lobbyId, kind) => {
      await client.rpc('send_reaction', { p_lobby_id: lobbyId, p_kind: kind });
    },
    subscribe: (lobbyId, handlers) => channels.open(lobbyId, () => channels.playerId(), handlers),
    subscribePlayer: (handlers) => channels.openPlayer(() => channels.playerId(), handlers),
  };
}
