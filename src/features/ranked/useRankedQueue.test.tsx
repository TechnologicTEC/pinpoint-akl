import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile, RankedStatus } from '../../lib/onlineTypes';
import type { PartyApi } from '../../lib/partyTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { PartyProvider } from '../../party/context';
import { deferred, fakeOnline, fakeParty } from '../../test/helpers';
import { matched, rankedStatus, waiting } from './testRanked';
import { useRankedQueue } from './useRankedQueue';

const START = Date.parse('2027-01-01T08:00:00Z');

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const lost = () => Promise.reject(new GameError('server_unavailable'));

type Call = OnlineApi['rankedStatus'];

/** The hook on its page, with a server that by default says the player is in no queue. */
async function arrive(
  answers: { rankedStatus?: Call; rankedEnqueue?: Call; rankedCancel?: Call } = {},
  state?: unknown,
) {
  const api = {
    rankedStatus: vi.fn<Call>(answers.rankedStatus ?? (async () => rankedStatus())),
    rankedEnqueue: vi.fn<Call>(answers.rankedEnqueue ?? (async () => waiting())),
    rankedCancel: vi.fn<Call>(answers.rankedCancel ?? (async () => rankedStatus())),
  };
  const unsubscribe = vi.fn();
  const subscribePlayer = vi.fn<PartyApi['subscribePlayer']>(() => unsubscribe);
  const online = fakeOnline({ getProfile: async () => ({ nickname: 'Tūī', rating: 1_016 }) as Profile, ...api });
  const party = fakeParty({ subscribePlayer });

  let children: ReactNode;
  function Page() {
    return <RequireOnline>{() => children}</RequireOnline>;
  }
  const router = createMemoryRouter(
    [
      { path: '/ranked', element: <Page /> },
      { path: '*', element: null },
    ],
    { initialEntries: [{ pathname: '/ranked', state }] },
  );
  const hook = renderHook(() => useRankedQueue(), {
    wrapper: (props: { children: ReactNode }) => {
      children = props.children;
      return (
        <OnlineProvider api={online}>
          <PartyProvider api={party}>
            <RouterProvider router={router} />
          </PartyProvider>
        </OnlineProvider>
      );
    },
  });
  await advance(0);
  return {
    ...api,
    router,
    unsubscribe,
    subscribePlayer,
    view: () => hook.result.current.view,
    find: () => act(async () => hook.result.current.find()),
    stop: () => act(async () => hook.result.current.stop()),
    ranked: () => act(async () => subscribePlayer.mock.calls.at(-1)![0].onRanked!()),
    path: () => router.state.location.pathname,
  };
}

describe('useRankedQueue: arriving', () => {
  it('asks how the player stands, and joins nothing', async () => {
    const page = await arrive();

    expect(page.view()).toEqual({ status: 'idle', standing: rankedStatus(), error: null });
    expect(page.rankedStatus).toHaveBeenCalledOnce();
    await advance(10_000);
    expect(page.rankedStatus).toHaveBeenCalledOnce();
    expect(page.rankedEnqueue).not.toHaveBeenCalled();
    expect(page.subscribePlayer).not.toHaveBeenCalled();
  });

  it('fails when the server cannot say, as one without ranked duels cannot', async () => {
    const page = await arrive({ rankedStatus: lost });
    expect(page.view()).toEqual({ status: 'failed' });
  });

  it('a match left by a reload is offered, not opened', async () => {
    const page = await arrive({ rankedStatus: async () => matched() });

    expect(page.view()).toMatchObject({ status: 'matched', code: 'ABC234' });
    await advance(10_000);
    expect(page.path()).toBe('/ranked');
  });

  it('a place in the queue left by a reload is kept', async () => {
    const page = await arrive({ rankedStatus: async () => waiting(7, 240) });

    expect(page.view()).toMatchObject({
      status: 'looking',
      wait: { since: START - 7_000, gap: 240 },
    });
    await advance(3_000);
    expect(page.rankedStatus).toHaveBeenCalledTimes(2);
  });

  it('with { find: true } looks at once, and forgets that it was asked to', async () => {
    const page = await arrive({}, { find: true });

    expect(page.rankedEnqueue).toHaveBeenCalledOnce();
    expect(page.rankedStatus).not.toHaveBeenCalled();
    expect(page.view()).toMatchObject({ status: 'looking' });
    // Going back to this page, or reloading it, must not join the queue.
    expect(page.router.state.location).toMatchObject({ pathname: '/ranked', state: null });
  });

  it('with { find: true } that is refused, says why beside how the player stands', async () => {
    const page = await arrive(
      { rankedEnqueue: () => Promise.reject(new GameError('match_running')) },
      { find: true },
    );
    expect(page.view()).toEqual({
      status: 'idle',
      standing: rankedStatus(),
      error: 'match_running',
    });
  });
});

describe('useRankedQueue: looking', () => {
  it('joins the queue, asks every 3 s, and takes the wait and the gap from the answers', async () => {
    const page = await arrive();
    page.rankedStatus.mockImplementation(async () => waiting(3, 160));

    await page.find();
    expect(page.view()).toEqual({
      status: 'looking',
      standing: waiting(),
      wait: { since: START, gap: 100 },
      stopping: false,
      unreachable: false,
    });
    await advance(2_999);
    expect(page.rankedStatus).toHaveBeenCalledTimes(1); // on arrival
    await advance(1);

    expect(page.rankedStatus).toHaveBeenCalledTimes(2);
    expect(page.view()).toMatchObject({ wait: { since: START, gap: 160 } });
    page.rankedStatus.mockImplementation(async () => waiting(60, null));
    await advance(3_000);
    expect(page.rankedStatus).toHaveBeenCalledTimes(3);
    expect(page.view()).toMatchObject({ wait: { gap: null } });
  });

  it('says that it is looking before the server has answered', async () => {
    const page = await arrive({ rankedEnqueue: () => new Promise(() => {}) });
    await page.find();
    expect(page.view()).toMatchObject({ status: 'looking', wait: null });
  });

  it('opens the match that it is given at once', async () => {
    const page = await arrive({ rankedEnqueue: async () => matched('XYZ789') });
    await page.find();
    expect(page.path()).toBe('/party/XYZ789');
    await advance(10_000);
    expect(page.rankedCancel).not.toHaveBeenCalled(); // going to the match is not giving up
  });

  it('opens the match that a later answer tells of', async () => {
    const page = await arrive();
    await page.find();
    page.rankedStatus.mockImplementation(async () => matched());
    await advance(3_000);

    expect(page.path()).toBe('/party/ABC234');
    expect(page.unsubscribe).toHaveBeenCalledOnce();
    expect(page.rankedCancel).not.toHaveBeenCalled();
  });

  it('asks at once when the topic says ranked', async () => {
    const page = await arrive();
    await page.find();
    expect(page.subscribePlayer).toHaveBeenCalledOnce();
    page.rankedStatus.mockImplementation(async () => matched());

    await page.ranked();

    expect(page.path()).toBe('/party/ABC234');
  });

  it('an answer that the event has overtaken changes nothing', async () => {
    const page = await arrive();
    await page.find();
    const slow = deferred<RankedStatus>();
    const quick = deferred<RankedStatus>();
    page.rankedStatus.mockReturnValueOnce(slow.promise).mockReturnValueOnce(quick.promise);
    await advance(3_000);
    await page.ranked();

    await act(async () => slow.resolve(waiting(3, 999)));
    expect(page.view()).toMatchObject({ wait: { gap: 100 } });
    await act(async () => quick.resolve(matched()));
    expect(page.path()).toBe('/party/ABC234');
  });

  it('asks at once when the tab is shown again, and not when it is hidden', async () => {
    const page = await arrive();
    await page.find();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    const change = (to: DocumentVisibilityState) => {
      visibility.mockReturnValue(to);
      return act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    };
    page.rankedStatus.mockImplementation(async () => waiting(1));

    await change('hidden');
    expect(page.rankedStatus).toHaveBeenCalledTimes(1);
    await change('visible');
    expect(page.rankedStatus).toHaveBeenCalledTimes(2);
  });

  it('joins again when the server has given up on it, once the tab can be seen', async () => {
    const page = await arrive();
    await page.find();
    await advance(1_000);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    await advance(4_000); // idle, but nobody is looking
    expect(page.rankedEnqueue).toHaveBeenCalledTimes(1);
    expect(page.view().status).toBe('looking');
    visibility.mockReturnValue('visible');
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));

    expect(page.rankedEnqueue).toHaveBeenCalledTimes(2);
    expect(page.view()).toMatchObject({ status: 'looking', wait: { since: START + 5_000 } });
  });

  it('carries on through answers that do not come, and says so from the second', async () => {
    const page = await arrive();
    await page.find();
    page.rankedStatus.mockImplementation(lost);

    await advance(3_000);
    expect(page.view()).toMatchObject({ status: 'looking', unreachable: false });
    await advance(3_000);
    expect(page.view()).toMatchObject({ status: 'looking', unreachable: true });
    page.rankedStatus.mockImplementation(async () => waiting(9, 280));
    await advance(3_000);

    expect(page.view()).toMatchObject({ unreachable: false, wait: { gap: 280 } });
  });

  it('a refusal is told, and nothing more is asked', async () => {
    const page = await arrive({
      rankedEnqueue: () => Promise.reject(new GameError('no_locations')),
    });
    await page.find();

    expect(page.view()).toMatchObject({ status: 'idle', error: 'no_locations' });
    await advance(10_000);
    expect(page.rankedStatus).toHaveBeenCalledOnce();
    expect(page.subscribePlayer).not.toHaveBeenCalled();
  });

  it('opens the match when the answer that it was joined, and matched, is lost', async () => {
    const page = await arrive({ rankedEnqueue: lost });
    page.rankedStatus.mockImplementation(async () => matched());

    await page.find();

    expect(page.path()).toBe('/party/ABC234');
  });

  it('keeps looking, and can stop, when the answer that it was joined is lost', async () => {
    const page = await arrive({ rankedEnqueue: lost });
    page.rankedStatus.mockImplementation(async () => waiting(1));
    await page.find();

    expect(page.view()).toMatchObject({ status: 'looking', wait: { gap: 100 } });
    expect(page.subscribePlayer).toHaveBeenCalledOnce();
    await page.stop();
    expect(page.rankedCancel).toHaveBeenCalledOnce();
    expect(page.view().status).toBe('idle');
  });

  it.each([
    ['from the page', undefined],
    ['with { find: true }', { find: true }],
  ])('asks until the server says whether it was joined, %s, and can stop meanwhile', async (_, state) => {
    const page = await arrive(
      { rankedEnqueue: lost, rankedStatus: state ? lost : undefined },
      state,
    );
    page.rankedStatus.mockImplementation(lost);
    if (!state) await page.find();

    expect(page.view()).toMatchObject({ status: 'looking', stopping: false });
    await advance(6_000);
    expect(page.view()).toMatchObject({ status: 'looking', unreachable: true });
    page.rankedStatus.mockImplementation(async () => matched());
    await advance(3_000);
    expect(page.path()).toBe('/party/ABC234');
    expect(page.rankedEnqueue).toHaveBeenCalledOnce();
  });

  it('says that the server was lost once it turns out that the player was not joined', async () => {
    const page = await arrive({ rankedEnqueue: lost });
    await page.find();

    expect(page.view()).toMatchObject({ status: 'idle', error: 'server_unavailable' });
    await advance(10_000);
    expect(page.rankedStatus).toHaveBeenCalledTimes(2);
  });

  it('a second press joins nothing more', async () => {
    const page = await arrive();
    await page.find();
    await page.find();
    expect(page.rankedEnqueue).toHaveBeenCalledOnce();
  });
});

describe('useRankedQueue: stopping', () => {
  it('leaves the queue, and then asks nothing more', async () => {
    const page = await arrive();
    await page.find();
    const cancelled = deferred<RankedStatus>();
    page.rankedCancel.mockReturnValueOnce(cancelled.promise);

    await page.stop();
    expect(page.view()).toMatchObject({ status: 'looking', stopping: true });
    await page.stop();
    await act(async () => cancelled.resolve(rankedStatus({ rating: 1_000 })));

    expect(page.rankedCancel).toHaveBeenCalledOnce();
    expect(page.view()).toEqual({
      status: 'idle',
      standing: rankedStatus({ rating: 1_000 }),
      error: null,
    });
    expect(page.unsubscribe).toHaveBeenCalledOnce();
    await advance(10_000);
    expect(page.rankedStatus).toHaveBeenCalledOnce();
  });

  it('a slow status answer after Stop looking changes nothing', async () => {
    const page = await arrive();
    await page.find();
    const slow = deferred<RankedStatus>();
    page.rankedStatus.mockReturnValueOnce(slow.promise);
    await advance(3_000);

    await page.stop();
    await act(async () => slow.resolve(waiting(3, 160)));

    expect(page.view()).toEqual({ status: 'idle', standing: rankedStatus(), error: null });
    await advance(10_000);
    expect(page.rankedStatus).toHaveBeenCalledTimes(2);
  });

  it('a match made while cancelling opens', async () => {
    const page = await arrive({ rankedCancel: async () => matched() });
    await page.find();
    await page.stop();
    expect(page.path()).toBe('/party/ABC234');
  });

  it('waits for the server to have put the player in the queue before taking them out', async () => {
    const joined = deferred<RankedStatus>();
    const page = await arrive({ rankedEnqueue: () => joined.promise });
    await page.find();
    await page.stop();
    expect(page.rankedCancel).not.toHaveBeenCalled();

    await act(async () => joined.resolve(waiting()));
    expect(page.rankedCancel).toHaveBeenCalledOnce();
    expect(page.view().status).toBe('idle');
  });

  it('asks to be taken out until the server answers, and does not join again meanwhile', async () => {
    const page = await arrive();
    await page.find();
    page.rankedCancel.mockImplementationOnce(lost).mockImplementationOnce(lost);

    await page.stop();
    await advance(3_000);
    expect(page.view()).toMatchObject({ stopping: true, unreachable: true });
    await advance(3_000);

    expect(page.rankedCancel).toHaveBeenCalledTimes(3);
    expect(page.view().status).toBe('idle');
    expect(page.rankedEnqueue).toHaveBeenCalledOnce();
  });
});

describe('useRankedQueue: leaving the page', () => {
  const go = (page: Awaited<ReturnType<typeof arrive>>) =>
    act(async () => void (await page.router.navigate('/play')));

  it('stops looking, and every timer with it', async () => {
    const page = await arrive();
    await page.find();
    await go(page);

    expect(page.rankedCancel).toHaveBeenCalledOnce();
    expect(page.unsubscribe).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(10_000);
    expect(page.rankedStatus).toHaveBeenCalledOnce();
    expect(page.path()).toBe('/play');
  });

  it('cancels nothing when it was not looking', async () => {
    const page = await arrive();
    await go(page);
    expect(page.rankedCancel).not.toHaveBeenCalled();
  });

  it('asks again to be taken out when that fails, and opens a match made first', async () => {
    const page = await arrive();
    await page.find();
    page.rankedCancel
      .mockImplementationOnce(lost)
      .mockImplementationOnce(lost)
      .mockImplementation(async () => matched());
    await go(page);
    expect(page.rankedCancel).toHaveBeenCalledOnce();

    await advance(6_000);

    expect(page.rankedCancel).toHaveBeenCalledTimes(3);
    expect(page.path()).toBe('/party/ABC234');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up once the server has dropped the player by itself', async () => {
    const page = await arrive();
    await page.find();
    page.rankedCancel.mockImplementation(lost);
    await go(page);
    await advance(60_000);
    expect(page.rankedCancel).toHaveBeenCalledTimes(6);
  });

  it('does not take the player out again once they are back on the page', async () => {
    const page = await arrive();
    await page.find();
    page.rankedCancel.mockImplementation(lost);
    await go(page);
    await act(async () => void (await page.router.navigate('/ranked')));
    await advance(10_000);
    expect(page.rankedCancel).toHaveBeenCalledOnce();
  });

  it.each([
    ['has not said', () => new Promise<RankedStatus>(() => {})],
    ['could not say', lost],
  ])('leaves the queue also when the server %s whether the player is in it', async (_, answer) => {
    const page = await arrive({ rankedStatus: answer, rankedCancel: async () => matched() });
    await go(page);

    expect(page.rankedCancel).toHaveBeenCalledOnce();
    expect(page.path()).toBe('/play'); // they asked for no match here
  });

  it('opens the match that was made first: not being there would be a loss', async () => {
    const page = await arrive({ rankedCancel: async () => matched() });
    await page.find();
    await go(page);
    expect(page.path()).toBe('/party/ABC234');
  });
});
