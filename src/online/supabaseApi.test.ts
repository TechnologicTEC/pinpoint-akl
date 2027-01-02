import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OnlineApi } from '../lib/onlineTypes';
import type { GameSettings } from '../lib/types';
import { camelize } from './camelize';
import type { RpcClient } from './client';
import { createSupabaseApi } from './supabaseApi';

const SETTINGS: GameSettings = { movement: 'nomove', timeLimitS: 60, rounds: 3 };
const SENT_SETTINGS = { movement: 'nomove', time_limit_s: 60, rounds: 3 };
const GUESS = { lat: -36.85, lng: 174.76 };

/** The api on a client that records each call and answers as the real one would, in camelCase. */
function setup(data: unknown = null) {
  const rpc = vi
    .fn<(fn: string, args?: Record<string, unknown>) => Promise<unknown>>()
    .mockResolvedValue(camelize(data));
  const api = createSupabaseApi({ rpc: rpc as RpcClient['rpc'] });
  return { api, rpc };
}

describe('createSupabaseApi', () => {
  it('startGame sends p_map_slug, p_settings in snake_case and p_challenge_slug', async () => {
    const { api, rpc } = setup();

    await api.startGame('west', SETTINGS, 'abcd2345');
    await api.startGame('west', SETTINGS);

    expect(rpc.mock.calls).toEqual([
      [
        'start_game',
        { p_map_slug: 'west', p_settings: SENT_SETTINGS, p_challenge_slug: 'abcd2345' },
      ],
      ['start_game', { p_map_slug: 'west', p_settings: SENT_SETTINGS, p_challenge_slug: null }],
    ]);
  });

  it('submitGuess with no guess sends null latitude and longitude', async () => {
    const { api, rpc } = setup();

    await api.submitGuess('g', 2, null);
    await api.submitGuess('g', 3, GUESS);

    expect(rpc.mock.calls).toEqual([
      ['submit_guess', { p_game_id: 'g', p_round_no: 2, p_lat: null, p_lng: null }],
      ['submit_guess', { p_game_id: 'g', p_round_no: 3, p_lat: GUESS.lat, p_lng: GUESS.lng }],
    ]);
  });

  it('getRound returns a target of {panoId}', async () => {
    const { api } = setup({ round_no: 1, target: { pano_id: 'abc_DEF' }, deadline: null });

    await expect(api.getRound('g')).resolves.toEqual({
      roundNo: 1,
      target: { panoId: 'abc_DEF' },
      deadline: null,
    });
  });

  describe('the deadline of a round', () => {
    afterEach(() => void vi.useRealTimers());

    // A minute is left, whatever this device's clock says.
    const timed = {
      round_no: 1,
      target: { pano_id: 'abc' },
      deadline: '2027-01-01T08:01:00+00:00',
      server_now: '2027-01-01T08:00:00+00:00',
    };

    it.each([
      ['fast', '2027-01-01T08:00:40.000Z', '2027-01-01T08:01:40.000Z'],
      ['slow', '2027-01-01T07:59:50.000Z', '2027-01-01T08:00:50.000Z'],
    ])('is on the clock of a device that is %s', async (_, deviceNow, deadline) => {
      vi.useFakeTimers({ now: new Date(deviceNow) });
      const { api } = setup(timed);
      const round = { roundNo: 1, target: { panoId: 'abc' }, deadline };

      await expect(api.getRound('g')).resolves.toEqual(round);
      await expect(api.reportBadLocation('g', 1)).resolves.toEqual(round);
    });

    it('stays null without a time limit', async () => {
      const { api } = setup({ ...timed, deadline: null });

      await expect(api.getRound('g')).resolves.toMatchObject({ deadline: null });
    });
  });

  it('getRound asks for another location when the round has no panorama', async () => {
    const { api, rpc } = setup();
    rpc
      .mockResolvedValueOnce({ roundNo: 2, target: { panoId: null } })
      .mockResolvedValueOnce({ roundNo: 2, target: { panoId: 'fresh' }, deadline: null });

    await expect(api.getRound('g')).resolves.toMatchObject({ target: { panoId: 'fresh' } });
    expect(rpc.mock.calls).toEqual([
      ['get_round', { p_game_id: 'g' }],
      ['report_bad_location', { p_game_id: 'g', p_round_no: 2 }],
    ]);
  });

  it('the other GameApi methods call their RPCs', async () => {
    const { api, rpc } = setup({ deadline: null });

    await api.listMaps();
    await api.getGame('g');
    await api.reportBadLocation('g', 4);
    await api.getSummary('g');

    expect(rpc.mock.calls).toEqual([
      ['list_maps'],
      ['get_game', { p_game_id: 'g' }],
      ['report_bad_location', { p_game_id: 'g', p_round_no: 4 }],
      ['get_summary', { p_game_id: 'g' }],
    ]);
  });

  // Keyed by method, so that the compiler rejects a table that leaves one out.
  const CONTRACT: {
    [M in keyof OnlineApi]: [Parameters<OnlineApi[M]>, string, Record<string, unknown>?];
  } = {
    getProfile: [['00000000-0000-4000-8000-000000000001'], 'get_profile', { p_id: '00000000-0000-4000-8000-000000000001' }],
    setNickname: [['Tūī'], 'set_nickname', { p_nickname: 'Tūī' }],
    myGames: [[5], 'my_games', { p_limit: 5 }],
    leaderboard: [
      ['west', 'move', 'week'],
      'leaderboard',
      { p_map_slug: 'west', p_movement: 'move', p_period: 'week' },
    ],
    getDaily: [[], 'get_daily'],
    createChallenge: [
      ['west', SETTINGS],
      'create_challenge',
      { p_map_slug: 'west', p_settings: SENT_SETTINGS },
    ],
    getChallenge: [['abcd2345'], 'get_challenge', { p_slug: 'abcd2345' }],
    challengeResults: [['abcd2345'], 'challenge_results', { p_slug: 'abcd2345' }],
    startStreak: [['west'], 'start_streak', { p_map_slug: 'west' }],
    submitStreakGuess: [
      ['g', 4, GUESS],
      'submit_streak_guess',
      { p_game_id: 'g', p_round_no: 4, p_lat: GUESS.lat, p_lng: GUESS.lng },
    ],
    claimAdmin: [['code'], 'claim_admin', { p_code: 'code' }],
    adminStatus: [[], 'admin_status'],
    adminLoadSuburbs: [
      [[{ type: 'Feature', properties: { id: 's1' } }]],
      'admin_load_suburbs',
      { p_features: [{ type: 'Feature', properties: { id: 's1' } }] },
    ],
    adminSaveChecked: [
      [[{ extId: 7, lat: -36.8, lng: 174.7, panoId: null }]],
      'admin_save_checked',
      { p_rows: [{ ext_id: 7, lat: -36.8, lng: 174.7, pano_id: null }] },
    ],
    adminRecheck: [
      [[{ id: 9, panoId: 'p' }]],
      'admin_recheck',
      { p_rows: [{ id: 9, pano_id: 'p' }] },
    ],
    explorerProgress: [[], 'explorer_progress'],
    browseMaps: [['likes', 2], 'browse_maps', { p_sort: 'likes', p_page: 2 }],
    myMaps: [[], 'my_maps'],
    getMap: [['abcd2345'], 'get_map', { p_slug: 'abcd2345' }],
    createMap: [
      ['West Coast', 'Black sand.'],
      'create_map',
      { p_name: 'West Coast', p_description: 'Black sand.' },
    ],
    updateMap: [
      ['abcd2345', 'West Coast', ''],
      'update_map',
      { p_slug: 'abcd2345', p_name: 'West Coast', p_description: '' },
    ],
    getMapDraft: [['abcd2345'], 'get_map_draft', { p_slug: 'abcd2345' }],
    addMapPlace: [
      ['abcd2345', { lat: -36.85, lng: 174.76 }, 'x'],
      'add_map_place',
      { p_slug: 'abcd2345', p_lat: -36.85, p_lng: 174.76, p_pano_id: 'x' },
    ],
    removeMapPlace: [
      ['abcd2345', 12],
      'remove_map_place',
      { p_slug: 'abcd2345', p_place_id: 12 },
    ],
    publishMap: [['abcd2345', true], 'publish_map', { p_slug: 'abcd2345', p_published: true }],
    deleteMap: [['abcd2345'], 'delete_map', { p_slug: 'abcd2345' }],
    likeMap: [['abcd2345', false], 'like_map', { p_slug: 'abcd2345', p_liked: false }],
    rankedEnqueue: [[], 'ranked_enqueue'],
    rankedStatus: [[], 'ranked_status'],
    rankedCancel: [[], 'ranked_cancel'],
    rankedBoard: [[], 'ranked_board'],
    friendRequest: [['Tūī'], 'friend_request', { p_nickname: 'Tūī' }],
    friendAnswer: [['p2', false], 'friend_answer', { p_player_id: 'p2', p_accept: false }],
    friendRemove: [['p2'], 'friend_remove', { p_player_id: 'p2' }],
    getFriends: [[], 'get_friends'],
    friendInvite: [['p2'], 'friend_invite', { p_player_id: 'p2' }],
    getInbox: [[], 'get_inbox'],
    dismissInvite: [['ABC234'], 'dismiss_invite', { p_code: 'ABC234' }],
  };
  // The server only says `true` to these.
  const NO_ANSWER = ['claimAdmin', 'deleteMap', 'friendInvite'];

  it.each(Object.entries(CONTRACT))(
    'every OnlineApi method calls the RPC of the contract with its argument names: %s',
    async (method, [args, fn, rpcArgs]) => {
      const { api, rpc } = setup({ is_me: true });
      const call = api[method as keyof OnlineApi] as (...given: unknown[]) => Promise<unknown>;

      const answer = await call(...args);

      expect(rpc.mock.calls).toEqual([rpcArgs ? [fn, rpcArgs] : [fn]]);
      expect(answer).toEqual(NO_ANSWER.includes(method) ? undefined : { isMe: true });
    },
  );

  it('getProfile without an id asks for the caller', async () => {
    const { api, rpc } = setup();

    await api.getProfile();

    expect(rpc).toHaveBeenCalledWith('get_profile', { p_id: null });
  });

  it('getProfile knows without asking that no player has an id that is not one', async () => {
    const { api, rpc } = setup();

    await expect(api.getProfile('not-an-id')).rejects.toMatchObject({ code: 'not_allowed' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('myGames without a limit leaves it to the server default', async () => {
    const { api, rpc } = setup();

    await api.myGames();

    // An undefined value is left out of the JSON that is sent; a null would override the default.
    expect(rpc).toHaveBeenCalledWith('my_games', { p_limit: undefined });
  });
});
