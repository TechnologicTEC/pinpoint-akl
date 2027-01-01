import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchState, PartyApi, PartyState } from '../lib/partyTypes';
import { GameError, type GameSettings } from '../lib/types';
import { deferred, fakeParty, TEST_MAPS } from '../test/helpers';
import { PartyProvider } from './context';
import { useLobby } from './useLobby';

const SETTINGS: GameSettings = { movement: 'move', timeLimitS: 60, rounds: 5 };
const PIN = { lat: -36.85, lng: 174.76 };
const DEVICE_AHEAD_MS = 40_000;
const START = Date.parse('2027-01-01T08:00:00Z'); // on the server's clock

const serverNow = () => Date.now() - DEVICE_AHEAD_MS;
const iso = (ms: number) => new Date(ms).toISOString();

beforeEach(() => void vi.useFakeTimers({ now: START + DEVICE_AHEAD_MS }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** What the server would send now. */
function stateAt(version: number, match: MatchState | null = null): PartyState {
  return {
    lobby: {
      id: 'l1',
      code: 'ABC234',
      hostId: 'me',
      mode: 'classic',
      map: TEST_MAPS[0],
      settings: SETTINGS,
      status: match ? 'in_match' : 'open',
      version,
    },
    members: [],
    match,
    serverNow: iso(serverNow()),
  };
}

function guessing(roundNo: number, deadline: number): MatchState {
  return {
    matchId: 'm1',
    mode: 'classic',
    map: TEST_MAPS[0],
    settings: SETTINGS,
    status: 'active',
    phase: 'guessing',
    roundNo,
    totalRounds: 5,
    multiplier: 1,
    target: { panoId: `pano${roundNo}` },
    heading: 0,
    startedAt: iso(deadline - 60_000),
    deadline: iso(deadline),
    phaseEndsAt: null,
    players: [],
    teams: null,
    myGuess: null,
    iAmIn: true,
    result: null,
    winners: null,
    winningTeam: null,
    xpGained: null,
  };
}

function results(roundNo: number, phaseEndsAt: number): MatchState {
  return {
    ...guessing(roundNo, 0),
    phase: 'results',
    target: null,
    heading: null,
    startedAt: null,
    deadline: null,
    phaseEndsAt: iso(phaseEndsAt),
  };
}

type Handlers = Parameters<PartyApi['subscribe']>[1];

/** The hook in the lobby ABC234, and the words of its channel. */
async function enter(first: PartyState | Error = stateAt(1), overrides: Partial<PartyApi> = {}) {
  const unsubscribe = vi.fn();
  const api = {
    joinLobby: vi.fn<PartyApi['joinLobby']>(() =>
      first instanceof Error ? Promise.reject(first) : Promise.resolve(first),
    ),
    getState: vi.fn<PartyApi['getState']>(async () => stateAt(1)),
    leaveLobby: vi.fn<PartyApi['leaveLobby']>().mockResolvedValue(undefined),
    subscribe: vi.fn<PartyApi['subscribe']>(() => unsubscribe),
  };
  const party = fakeParty({ ...api, ...overrides });
  const hook = renderHook(({ code }) => useLobby(code), {
    initialProps: { code: 'ABC234' },
    wrapper: ({ children }: { children: ReactNode }) => (
      <PartyProvider api={party}>{children}</PartyProvider>
    ),
  });
  await advance(0);
  const channel = api.subscribe.mock.calls[0]?.[1] as Required<Handlers>;
  return { ...hook, ...api, unsubscribe, channel };
}

type Entered = Awaited<ReturnType<typeof enter>>;

function ready({ result }: Pick<Entered, 'result'>) {
  const { view } = result.current;
  if (view.status !== 'ready') throw new Error(`the lobby is ${view.status}`);
  return view;
}
const version = (lobby: Entered) => ready(lobby).state.lobby.version;

describe('useLobby: joining', () => {
  it('joins with the code, then listens on the topic of the lobby', async () => {
    const joined = deferred<PartyState>();
    const joinLobby = vi.fn(() => joined.promise);
    const lobby = await enter(undefined, { joinLobby });
    expect(joinLobby.mock.calls).toEqual([['ABC234']]);
    expect(lobby.result.current.view).toEqual({ status: 'joining' });
    expect(lobby.subscribe).not.toHaveBeenCalled();

    const state = stateAt(1);
    await act(async () => joined.resolve(state));

    expect(lobby.result.current.view).toEqual({
      status: 'ready',
      state,
      offsetMs: -DEVICE_AHEAD_MS,
      onlineIds: [],
      connected: false,
      reactions: [],
    });
    expect(lobby.subscribe).toHaveBeenCalledExactlyOnceWith('l1', expect.any(Object));
  });

  it.each([
    ['its code', new GameError('lobby_full'), 'lobby_full'],
    ['unexpected', new Error('boom'), 'unexpected'],
  ])('a failure to join is failed with %s', async (_, failure, code) => {
    const lobby = await enter(failure);

    expect(lobby.result.current.view).toEqual({ status: 'failed', code });
    await advance(10_000);
    expect(lobby.getState).not.toHaveBeenCalled();
  });

  it('another code leads to another lobby', async () => {
    const lobby = await enter();
    const joined = deferred<PartyState>();
    lobby.joinLobby.mockReturnValueOnce(joined.promise);

    lobby.rerender({ code: 'XYZ789' });

    expect(lobby.joinLobby).toHaveBeenLastCalledWith('XYZ789');
    expect(lobby.result.current.view).toEqual({ status: 'joining' });
    expect(lobby.unsubscribe).toHaveBeenCalledOnce();
    await act(async () => joined.resolve(stateAt(3)));
    expect(version(lobby)).toBe(3);
  });
});

describe('useLobby: keeping up', () => {
  it('shows who is online and whether the channel is connected', async () => {
    const lobby = await enter();

    act(() => {
      lobby.channel.onStatus(true);
      lobby.channel.onPresence(['me', 'p2']);
    });

    expect(ready(lobby)).toMatchObject({ connected: true, onlineIds: ['me', 'p2'] });
  });

  it('three broadcasts together cause one fetch', async () => {
    const lobby = await enter();
    lobby.getState.mockImplementation(async () => stateAt(4));

    act(() => [2, 3, 4].forEach((version) => lobby.channel.onChanged(version)));
    await advance(0);

    expect(lobby.getState.mock.calls).toEqual([['l1']]);
    expect(version(lobby)).toBe(4);
  });

  it('fetches once more when a newer version was announced meanwhile', async () => {
    const lobby = await enter();
    const answers = [deferred<PartyState>(), deferred<PartyState>()];
    lobby.getState
      .mockReturnValueOnce(answers[0].promise)
      .mockReturnValueOnce(answers[1].promise);

    act(() => lobby.channel.onChanged(2));
    act(() => [3, 4].forEach((version) => lobby.channel.onChanged(version)));
    expect(lobby.getState).toHaveBeenCalledTimes(1);
    await act(async () => answers[0].resolve(stateAt(2)));
    expect(lobby.getState).toHaveBeenCalledTimes(2);
    await act(async () => answers[1].resolve(stateAt(4)));

    expect(lobby.getState).toHaveBeenCalledTimes(2);
    expect(version(lobby)).toBe(4);
  });

  it('does not fetch a version it already holds', async () => {
    const lobby = await enter(stateAt(5));

    act(() => [4, 5].forEach((version) => lobby.channel.onChanged(version)));

    expect(lobby.getState).not.toHaveBeenCalled();
  });

  it('an older state never replaces a newer one', async () => {
    const setReady = vi.fn(async () => stateAt(6));
    const lobby = await enter(stateAt(4), { setReady });
    const slow = deferred<PartyState>();
    lobby.getState.mockReturnValueOnce(slow.promise);

    act(() => lobby.channel.onChanged(5));
    await act(async () => lobby.result.current.actions.setReady(true));
    await act(async () => slow.resolve(stateAt(5)));

    expect(version(lobby)).toBe(6);
  });

  it('fetches every 5 s, whether or not the last fetch worked', async () => {
    const lobby = await enter();
    lobby.getState.mockRejectedValueOnce(new GameError('server_unavailable'));

    await advance(4_999);
    expect(lobby.getState).not.toHaveBeenCalled();
    await advance(1);
    expect(lobby.getState).toHaveBeenCalledTimes(1);
    expect(version(lobby)).toBe(1);
    lobby.getState.mockImplementation(async () => stateAt(2));
    await advance(5_000);

    expect(lobby.getState).toHaveBeenCalledTimes(2);
    expect(version(lobby)).toBe(2);
  });

  it('fetches at once when the tab can be seen again, and not when it is hidden', async () => {
    const lobby = await enter();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');

    visibility.mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(lobby.getState).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));

    expect(lobby.getState).toHaveBeenCalledTimes(1);
    await advance(0);
  });

  it('fetches at once when the channel is back', async () => {
    const lobby = await enter();
    act(() => lobby.channel.onStatus(true));
    expect(lobby.getState).not.toHaveBeenCalled();

    act(() => lobby.channel.onStatus(false));
    expect(ready(lobby).connected).toBe(false);
    expect(lobby.getState).not.toHaveBeenCalled();
    await act(async () => lobby.channel.onStatus(true));

    expect(ready(lobby).connected).toBe(true);
    expect(lobby.getState).toHaveBeenCalledTimes(1);
  });

  it('fails when the player is no longer in the lobby', async () => {
    const lobby = await enter();
    lobby.getState.mockRejectedValue(new GameError('not_in_lobby'));

    await advance(5_000);
    expect(lobby.result.current.view).toEqual({ status: 'failed', code: 'not_in_lobby' });
    expect(lobby.unsubscribe).toHaveBeenCalledOnce();
    await advance(20_000);

    expect(lobby.getState).toHaveBeenCalledTimes(1);
  });
});

describe('useLobby: ticks', () => {
  /** In a match, where the fetches bring nothing new. */
  async function enterMatch(match: MatchState, tick: PartyApi['tick']) {
    const state = stateAt(1, match);
    const lobby = await enter(state, { tick });
    lobby.getState.mockImplementation(async () => ({ ...state, serverNow: iso(serverNow()) }));
    return lobby;
  }

  it('a tick is sent 2.2 s after the deadline by the server’s clock with the device clock 40 s fast', async () => {
    const tick = vi.fn(async () => stateAt(2, results(1, serverNow() + 8_000)));
    const lobby = await enterMatch(guessing(1, START + 30_000), tick);

    await advance(32_199);
    expect(tick).not.toHaveBeenCalled();
    await advance(1);

    expect(tick.mock.calls).toEqual([['m1']]);
    expect(ready(lobby).state.match?.phase).toBe('results');
  });

  it('a tick is sent 0.2 s after the results phase, and none once the match is over', async () => {
    const over: MatchState = { ...results(5, 0), status: 'finished', phase: 'over' };
    const tick = vi.fn(async () => stateAt(2, over));
    const lobby = await enterMatch(results(5, START + 8_000), tick);

    await advance(8_199);
    expect(tick).not.toHaveBeenCalled();
    await advance(1);
    expect(tick).toHaveBeenCalledTimes(1);
    expect(ready(lobby).state.match?.phase).toBe('over');
    await advance(60_000);

    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('a deadline that moves takes the tick with it', async () => {
    const tick = vi.fn(async () => stateAt(3, results(1, serverNow() + 8_000)));
    const lobby = await enterMatch(guessing(1, START + 60_000), tick);
    lobby.getState.mockImplementation(async () => stateAt(2, guessing(1, START + 15_000)));

    act(() => lobby.channel.onChanged(2));
    await advance(17_199);
    expect(tick).not.toHaveBeenCalled();
    await advance(1);

    expect(tick).toHaveBeenCalledTimes(1);
  });

  it.each(['round_over', 'unknown_match', 'server_unavailable'] as const)(
    'a tick that fails with %s shows no error, and another follows while the phase is overdue',
    async (code) => {
      const tick = vi
        .fn<PartyApi['tick']>()
        .mockRejectedValueOnce(new GameError(code))
        .mockImplementation(async () => stateAt(2, guessing(2, serverNow() + 60_000)));
      const lobby = await enterMatch(results(1, START + 1_000), tick);

      await advance(1_200);
      expect(tick).toHaveBeenCalledTimes(1);
      expect(lobby.result.current.actionError).toBeNull();
      expect(version(lobby)).toBe(1);
      await advance(1_999);
      expect(tick).toHaveBeenCalledTimes(1);
      await advance(1);

      expect(tick).toHaveBeenCalledTimes(2);
      expect(ready(lobby).state.match?.roundNo).toBe(2);
    },
  );
});

describe('useLobby: actions', () => {
  it.each<[string, keyof PartyApi, unknown[], (lobby: Entered) => void]>([
    ['setReady', 'setReady', ['l1', true], (l) => l.result.current.actions.setReady(true)],
    ['setTeam', 'setTeam', ['l1', 2], (l) => l.result.current.actions.setTeam(2)],
    [
      'update',
      'updateLobby',
      ['l1', 'duel', 'west', SETTINGS],
      (l) => l.result.current.actions.update('duel', 'west', SETTINGS),
    ],
    ['start', 'startMatch', ['l1'], (l) => l.result.current.actions.start()],
    ['guess', 'guess', ['m1', 3, PIN], (l) => l.result.current.actions.guess(PIN)],
    ['reportBad', 'reportBad', ['m1', 3], (l) => l.result.current.actions.reportBad()],
    ['rematch', 'rematch', ['l1'], (l) => l.result.current.actions.rematch()],
  ])('%s applies the state it is given, and is busy until then', async (_, method, args, press) => {
    const answer = deferred<PartyState>();
    const call = vi.fn(() => answer.promise);
    const lobby = await enter(stateAt(1, guessing(3, START + 60_000)), { [method]: call });
    expect(lobby.result.current.busy).toBe(false);

    act(() => press(lobby));
    expect(lobby.result.current.busy).toBe(true);
    act(() => press(lobby)); // ignored
    await act(async () => answer.resolve(stateAt(2)));

    expect(call.mock.calls).toEqual([args]);
    expect(lobby.result.current.busy).toBe(false);
    expect(version(lobby)).toBe(2);
  });

  it('a failed action leaves its code until the next one', async () => {
    const startMatch = vi
      .fn<PartyApi['startMatch']>()
      .mockRejectedValueOnce(new GameError('not_enough_players'))
      .mockImplementation(async () => stateAt(2));
    const lobby = await enter(undefined, { startMatch });

    await act(async () => lobby.result.current.actions.start());
    expect(lobby.result.current).toMatchObject({ busy: false, actionError: 'not_enough_players' });
    await advance(5_000);
    expect(lobby.result.current.actionError).toBe('not_enough_players');
    await act(async () => lobby.result.current.actions.start());

    expect(lobby.result.current.actionError).toBeNull();
    expect(version(lobby)).toBe(2);
  });

  it.each(['already_guessed', 'round_over'] as const)(
    'a guess refused with %s is no error: the state is fetched',
    async (code) => {
      const guess = vi.fn().mockRejectedValue(new GameError(code));
      const lobby = await enter(stateAt(1, guessing(1, START + 60_000)), { guess });
      lobby.getState.mockImplementation(async () => stateAt(2));

      await act(async () => lobby.result.current.actions.guess(PIN));

      expect(lobby.result.current).toMatchObject({ busy: false, actionError: null });
      expect(lobby.getState).toHaveBeenCalledTimes(1);
      expect(version(lobby)).toBe(2);
    },
  );

  it('react sends the reaction and tells of a failure', async () => {
    const react = vi.fn().mockRejectedValue(new GameError('rate_limited'));
    const lobby = await enter(undefined, { react });

    await act(async () => lobby.result.current.actions.react('wave'));

    expect(react.mock.calls).toEqual([['l1', 'wave']]);
    expect(lobby.result.current).toMatchObject({ busy: false, actionError: 'rate_limited' });
  });

  it('a reaction that arrives is kept for 3 s', async () => {
    const lobby = await enter();

    act(() => lobby.channel.onReaction('p2', 'gg'));
    await advance(1_000);
    act(() => lobby.channel.onReaction('p2', 'gg'));
    const [first, second] = ready(lobby).reactions;
    expect(first).toMatchObject({ playerId: 'p2', kind: 'gg' });
    expect(second.id).not.toBe(first.id);

    await advance(1_999);
    expect(ready(lobby).reactions).toHaveLength(2);
    await advance(1);
    expect(ready(lobby).reactions).toEqual([second]);
    await advance(1_000);
    expect(ready(lobby).reactions).toEqual([]);
  });
});

describe('useLobby: going', () => {
  it('leave stops listening and leaves, and resolves even when that fails', async () => {
    const lobby = await enter();
    lobby.leaveLobby.mockRejectedValue(new GameError('server_unavailable'));

    await act(async () => {
      await expect(lobby.result.current.actions.leave()).resolves.toBeUndefined();
    });
    expect(lobby.unsubscribe).toHaveBeenCalledOnce();
    expect(lobby.leaveLobby.mock.calls).toEqual([['l1']]);
    await advance(20_000);

    expect(lobby.getState).not.toHaveBeenCalled();
  });

  it('leave before the lobby has answered leaves it once it has', async () => {
    const joined = deferred<PartyState>();
    const lobby = await enter(undefined, { joinLobby: () => joined.promise });

    let left!: Promise<void>;
    act(() => void (left = lobby.result.current.actions.leave()));
    expect(lobby.leaveLobby).not.toHaveBeenCalled();
    await act(async () => joined.resolve(stateAt(1)));
    await left;

    expect(lobby.leaveLobby.mock.calls).toEqual([['l1']]);
    expect(lobby.subscribe).not.toHaveBeenCalled();
  });

  it('unmount does not leave, but stops listening and clears every timer', async () => {
    const lobby = await enter(stateAt(1, guessing(1, START + 30_000)));
    act(() => lobby.channel.onReaction('p2', 'gg'));

    lobby.unmount();

    expect(lobby.unsubscribe).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(60_000);
    expect(lobby.getState).not.toHaveBeenCalled();
    expect(lobby.leaveLobby).not.toHaveBeenCalled();
  });

  it('unmount before the lobby has answered listens to nothing', async () => {
    const joined = deferred<PartyState>();
    const lobby = await enter(undefined, { joinLobby: () => joined.promise });

    lobby.unmount();
    await act(async () => joined.resolve(stateAt(1)));

    expect(lobby.subscribe).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
