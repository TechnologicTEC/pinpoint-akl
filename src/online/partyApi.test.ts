import { describe, expect, it, vi } from 'vitest';
import type { PartyApi } from '../lib/partyTypes';
import type { GameSettings } from '../lib/types';
import type { RpcClient } from './client';
import { createPartyApi } from './partyApi';
import type { LobbyChannels } from './realtime';

const SETTINGS: GameSettings = { movement: 'nomove', timeLimitS: 60, rounds: 3 };
const SENT_SETTINGS = { movement: 'nomove', time_limit_s: 60, rounds: 3 };
const PIN = { lat: -36.85, lng: 174.76 };
const ANSWER = { serverNow: '2027-01-01T08:00:00+00:00' };

function setup() {
  const rpc = vi
    .fn<(fn: string, args?: Record<string, unknown>) => Promise<unknown>>()
    .mockResolvedValue(ANSWER);
  const stop = vi.fn();
  const channels = {
    open: vi.fn<LobbyChannels['open']>().mockReturnValue(stop),
    openPlayer: vi.fn<LobbyChannels['openPlayer']>().mockReturnValue(stop),
    playerId: vi.fn<LobbyChannels['playerId']>().mockResolvedValue('p1'),
  };
  return { api: createPartyApi({ rpc: rpc as RpcClient['rpc'] }, channels), rpc, channels, stop };
}

type RpcMethod = Exclude<keyof PartyApi, 'subscribe' | 'subscribePlayer'>;

// Keyed by method, so that the compiler rejects a table that leaves one out.
const CONTRACT: {
  [M in RpcMethod]: [Parameters<PartyApi[M]>, string, Record<string, unknown>];
} = {
  createLobby: [
    ['duel', 'west', SETTINGS],
    'create_lobby',
    { p_mode: 'duel', p_map_slug: 'west', p_settings: SENT_SETTINGS },
  ],
  joinLobby: [['ABC234'], 'join_lobby', { p_code: 'ABC234' }],
  leaveLobby: [['l1'], 'leave_lobby', { p_lobby_id: 'l1' }],
  updateLobby: [
    ['l1', 'survival', 'auckland', SETTINGS],
    'update_lobby',
    { p_lobby_id: 'l1', p_mode: 'survival', p_map_slug: 'auckland', p_settings: SENT_SETTINGS },
  ],
  setReady: [['l1', true], 'set_ready', { p_lobby_id: 'l1', p_ready: true }],
  setTeam: [['l1', 2], 'set_team', { p_lobby_id: 'l1', p_team: 2 }],
  startMatch: [['l1'], 'start_match', { p_lobby_id: 'l1' }],
  getState: [['l1'], 'get_lobby_state', { p_lobby_id: 'l1' }],
  guess: [
    ['m1', 4, PIN],
    'match_guess',
    { p_match_id: 'm1', p_round_no: 4, p_lat: PIN.lat, p_lng: PIN.lng },
  ],
  tick: [['m1'], 'match_tick', { p_match_id: 'm1' }],
  reportBad: [['m1', 4], 'match_report_bad', { p_match_id: 'm1', p_round_no: 4 }],
  reportDown: [['m1'], 'match_report_down', { p_match_id: 'm1' }],
  rematch: [['l1'], 'rematch', { p_lobby_id: 'l1' }],
  claimHost: [['l1'], 'claim_host', { p_lobby_id: 'l1' }],
  react: [['l1', 'gg'], 'send_reaction', { p_lobby_id: 'l1', p_kind: 'gg' }],
};
const METHODS = Object.keys(CONTRACT) as RpcMethod[];
const NO_ANSWER: RpcMethod[] = ['leaveLobby', 'react'];

describe('createPartyApi', () => {
  it.each(METHODS)('%s calls its RPC and gives its answer', async (method) => {
    const { api, rpc } = setup();
    const [args, fn, sent] = CONTRACT[method];

    const answer = await (api[method] as (...args: unknown[]) => Promise<unknown>)(...args);

    expect(rpc.mock.calls).toEqual([[fn, sent]]);
    expect(answer).toEqual(NO_ANSWER.includes(method) ? undefined : ANSWER);
  });

  it('subscribe opens the channel of the lobby as the player of the session', async () => {
    const { api, rpc, channels, stop } = setup();
    const handlers = { onChanged: vi.fn(), onReaction: vi.fn(), onPresence: vi.fn() };

    const unsubscribe = api.subscribe('l1', handlers);

    expect(channels.open).toHaveBeenCalledExactlyOnceWith('l1', expect.any(Function), handlers);
    await expect(channels.open.mock.calls[0][1]()).resolves.toBe('p1');
    expect(rpc).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    unsubscribe();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('subscribePlayer opens the own channel of the player of the session', async () => {
    const { api, rpc, channels, stop } = setup();
    const handlers = { onInbox: vi.fn(), onRanked: vi.fn() };

    const unsubscribe = api.subscribePlayer(handlers);

    expect(channels.openPlayer).toHaveBeenCalledExactlyOnceWith(expect.any(Function), handlers);
    await expect(channels.openPlayer.mock.calls[0][0]()).resolves.toBe('p1');
    expect(rpc).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    unsubscribe();
    expect(stop).toHaveBeenCalledOnce();
  });
});
