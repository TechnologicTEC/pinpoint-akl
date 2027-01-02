import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../test/helpers';
import { createLobbyChannels, type ChannelLike, type SupabaseLike } from './realtime';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const flush = () => vi.advanceTimersByTimeAsync(0);

/** A channel that the test speaks for. */
class FakeChannel implements ChannelLike {
  heard = new Map<string, (message: { payload?: unknown }) => void>();
  report: (status: string) => void = () => {};
  present: Record<string, object[]> = {};
  track = vi.fn().mockResolvedValue('ok');

  on(type: string, { event }: { event: string }, listener: (message: object) => void) {
    this.heard.set(`${type} ${event}`, listener);
    return this;
  }
  presenceState() {
    return this.present;
  }
  subscribe(report: (status: string) => void) {
    this.report = report;
    return this;
  }
}

function setup() {
  const steps: string[] = [];
  const opened: FakeChannel[] = [];
  const supabase = {
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'me' } } } }) },
    realtime: { setAuth: vi.fn(async () => void steps.push('setAuth')) },
    channel: vi.fn<SupabaseLike['channel']>(() => {
      steps.push('channel');
      const channel = new FakeChannel();
      opened.push(channel);
      return channel;
    }),
    // The real one tells the channel that it is closed.
    removeChannel: vi.fn(async (channel: ChannelLike): Promise<unknown> => {
      steps.push('remove');
      (channel as FakeChannel).report('CLOSED');
      return 'ok';
    }),
  };
  const getSupabase = vi.fn(async (): Promise<SupabaseLike> => supabase);
  const channels = createLobbyChannels(getSupabase);
  const handlers = {
    onChanged: vi.fn(),
    onReaction: vi.fn(),
    onPresence: vi.fn(),
    onStatus: vi.fn(),
  };
  const open = () => channels.open('l1', channels.playerId, handlers);
  return { supabase, getSupabase, channels, handlers, open, opened, steps };
}

async function setupJoined() {
  const all = setup();
  const close = all.open();
  await flush();
  all.opened[0].report('SUBSCRIBED');
  return { ...all, close, channel: all.opened[0] };
}

describe('createLobbyChannels', () => {
  it('opens one private channel, once Realtime has the session', async () => {
    const { supabase, open, opened, steps } = setup();

    open();
    await flush();

    expect(steps).toEqual(['setAuth', 'channel']);
    expect(supabase.channel.mock.calls).toEqual([['lobby:l1', { config: { private: true } }]]);
    expect([...opened[0].heard.keys()]).toEqual([
      'broadcast changed',
      'broadcast reaction',
      'presence sync',
    ]);
  });

  it('passes on what is broadcast', async () => {
    const { channel, handlers } = await setupJoined();

    channel.heard.get('broadcast changed')!({ payload: { version: 7, id: 'x' } });
    channel.heard.get('broadcast reaction')!({
      payload: { player_id: 'p2', kind: 'wow', id: 'y' },
    });

    expect(handlers.onChanged.mock.calls).toEqual([[7]]);
    expect(handlers.onReaction.mock.calls).toEqual([['p2', 'wow']]);
  });

  it('says it is there once subscribed, and not before', async () => {
    const { open, opened, handlers } = setup();
    open();
    await flush();
    expect(opened[0].track).not.toHaveBeenCalled();
    expect(handlers.onStatus).not.toHaveBeenCalled();

    opened[0].report('SUBSCRIBED');

    expect(opened[0].track.mock.calls).toEqual([[{ player_id: 'me' }]]);
    expect(handlers.onStatus.mock.calls).toEqual([[true]]);
  });

  it('lists each player who is present once, whatever number of tabs they have open', async () => {
    const { channel, handlers } = await setupJoined();
    channel.present = {
      a: [{ presence_ref: '1', player_id: 'me' }],
      b: [{ presence_ref: '2', player_id: 'p2' }],
      c: [{ presence_ref: '3', player_id: 'me' }],
    };

    channel.heard.get('presence sync')!({});

    expect(handlers.onPresence.mock.calls).toEqual([[['me', 'p2']]]);
  });

  it.each(['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'])(
    'on %s it says so and subscribes again after a second',
    async (status) => {
      const { channel, supabase, handlers, opened, steps } = await setupJoined();
      handlers.onStatus.mockClear();

      channel.report(status);
      expect(handlers.onStatus.mock.calls).toEqual([[false]]);
      await vi.advanceTimersByTimeAsync(999);
      expect(opened).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(supabase.removeChannel.mock.calls).toEqual([[channel]]);
      expect(steps).toEqual(['setAuth', 'channel', 'remove', 'setAuth', 'channel']);
      opened[1].report('SUBSCRIBED');
      expect(handlers.onStatus.mock.calls).toEqual([[false], [true]]);
      expect(opened[1].track).toHaveBeenCalledOnce();
    },
  );

  it('waits 1 s, 2 s, 5 s and then 10 s each time, and starts over once it is back', async () => {
    const { opened } = await setupJoined();
    const last = () => opened[opened.length - 1];

    for (const waitMs of [1_000, 2_000, 5_000, 10_000, 10_000]) {
      const before = opened.length;
      last().report('CHANNEL_ERROR');
      await vi.advanceTimersByTimeAsync(waitMs - 1);
      expect(opened).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(opened).toHaveLength(before + 1);
    }

    last().report('SUBSCRIBED');
    const before = opened.length;
    last().report('CLOSED');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(opened).toHaveLength(before + 1);
  });

  it('tries again when the client, the token or the session cannot be had', async () => {
    const { getSupabase, supabase, handlers, open, opened } = setup();
    getSupabase.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    supabase.realtime.setAuth.mockRejectedValueOnce(new Error('no token'));
    supabase.auth.getSession.mockResolvedValueOnce({ data: { session: null } });

    open();
    await flush();
    expect(handlers.onStatus.mock.calls).toEqual([[false]]);
    await vi.advanceTimersByTimeAsync(1_000 + 2_000);
    expect(opened).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(opened).toHaveLength(1);
  });

  it('stops for good when told to: no word, no retry', async () => {
    const { channel, close, supabase, handlers, opened } = await setupJoined();
    handlers.onStatus.mockClear();

    close();
    channel.heard.get('broadcast changed')!({ payload: { version: 8 } });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(supabase.removeChannel.mock.calls).toEqual([[channel]]);
    expect(handlers.onStatus).not.toHaveBeenCalled();
    expect(handlers.onChanged).not.toHaveBeenCalled();
    expect(opened).toHaveLength(1);
  });

  it('stops while it waits to try again', async () => {
    const { channel, close, opened } = await setupJoined();
    channel.report('CHANNEL_ERROR');

    close();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(opened).toHaveLength(1);
  });

  it('opens nothing when it was stopped before the client was there', async () => {
    const { open, opened } = setup();

    open()();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(opened).toHaveLength(0);
  });

  // supabase-js gives the old channel out again until the server has let it go.
  it('opens a lobby again only after its last channel is gone', async () => {
    const { supabase, close, open, opened } = await setupJoined();
    const removed = deferred<unknown>();
    supabase.removeChannel.mockReturnValueOnce(removed.promise);

    close();
    open();
    await flush();
    expect(opened).toHaveLength(1);
    removed.resolve('ok');
    await flush();

    expect(opened).toHaveLength(2);
  });
});

describe('the player channel', () => {
  const listener = () => ({ onInbox: vi.fn(), onRanked: vi.fn(), onStatus: vi.fn() });

  async function setupPlayer() {
    const { channels, opened, supabase, steps, open } = setup();
    const handlers = listener();
    const openPlayer = (given: Parameters<typeof channels.openPlayer>[1]) =>
      channels.openPlayer(channels.playerId, given);
    const close = openPlayer(handlers);
    await flush();
    opened[0].report('SUBSCRIBED');
    return { channel: opened[0], opened, supabase, steps, handlers, openPlayer, close, openLobby: open };
  }

  it('opens player:<id> privately, passes on inbox and ranked, and tracks nobody', async () => {
    const { channel, supabase, steps, handlers } = await setupPlayer();

    expect(steps).toEqual(['setAuth', 'channel']);
    expect(supabase.channel.mock.calls).toEqual([['player:me', { config: { private: true } }]]);
    expect([...channel.heard.keys()]).toEqual(['broadcast inbox', 'broadcast ranked']);
    expect(handlers.onStatus.mock.calls).toEqual([[true]]);
    expect(channel.track).not.toHaveBeenCalled();

    channel.heard.get('broadcast inbox')!({ payload: {} });
    expect(handlers.onInbox).toHaveBeenCalledOnce();
    expect(handlers.onRanked).not.toHaveBeenCalled();
    channel.heard.get('broadcast ranked')!({ payload: {} });
    expect(handlers.onInbox).toHaveBeenCalledOnce();
    expect(handlers.onRanked).toHaveBeenCalledOnce();
  });

  it('opens the player channel again with the same waits after it drops', async () => {
    const { opened, handlers } = await setupPlayer();
    handlers.onStatus.mockClear();

    for (const waitMs of [1_000, 2_000, 5_000, 10_000, 10_000]) {
      const before = opened.length;
      opened[before - 1].report('CHANNEL_ERROR');
      await vi.advanceTimersByTimeAsync(waitMs - 1);
      expect(opened).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(opened).toHaveLength(before + 1);
    }

    opened.at(-1)!.report('SUBSCRIBED');
    expect(handlers.onStatus.mock.calls).toEqual([...Array(5).fill([false]), [true]]);
  });

  it('needs none of the handlers', async () => {
    const { opened, openPlayer, close } = await setupPlayer();
    close();
    openPlayer({});
    await flush();

    expect(() => {
      opened[1].report('SUBSCRIBED');
      opened[1].heard.get('broadcast inbox')!({ payload: {} });
      opened[1].heard.get('broadcast ranked')!({ payload: {} });
    }).not.toThrow();
  });

  // supabase-js gives the one channel of a topic to everybody who asks for it, so a second opening
  // would never hear that it is up, and either closing would end both.
  it('is one channel for all who listen, and stays until the last has stopped', async () => {
    const { channel, opened, supabase, handlers, openPlayer, close } = await setupPlayer();
    const second = listener();

    const closeSecond = openPlayer(second);
    await flush();
    expect(opened).toHaveLength(1);
    expect(second.onStatus.mock.calls).toEqual([[true]]);
    channel.heard.get('broadcast inbox')!({ payload: {} });
    expect(handlers.onInbox).toHaveBeenCalledOnce();
    expect(second.onInbox).toHaveBeenCalledOnce();

    close();
    close(); // a second time changes nothing
    channel.heard.get('broadcast ranked')!({ payload: {} });
    expect(handlers.onRanked).not.toHaveBeenCalled();
    expect(second.onRanked).toHaveBeenCalledOnce();
    expect(supabase.removeChannel).not.toHaveBeenCalled();

    closeSecond();
    expect(supabase.removeChannel.mock.calls).toEqual([[channel]]);
    openPlayer(listener());
    await flush();
    expect(opened).toHaveLength(2);
  });

  it('does not tell a new listener that a dropped channel is up', async () => {
    const { channel, openPlayer } = await setupPlayer();
    channel.report('CHANNEL_ERROR');
    const second = listener();

    openPlayer(second);

    expect(second.onStatus).not.toHaveBeenCalled();
  });

  it('waits for the last channel of its own topic to go, whatever the lobby does meanwhile', async () => {
    const { supabase, opened, close, openPlayer, openLobby } = await setupPlayer();
    const removed = deferred<unknown>();
    supabase.removeChannel.mockReturnValueOnce(removed.promise);

    close();
    const closeLobby = openLobby();
    await flush();
    expect(supabase.channel.mock.lastCall![0]).toBe('lobby:l1');
    closeLobby();
    openPlayer(listener());
    await flush();
    expect(opened).toHaveLength(2);
    removed.resolve('ok');
    await flush();

    expect(opened).toHaveLength(3);
    expect(supabase.channel.mock.lastCall![0]).toBe('player:me');
  });
});
