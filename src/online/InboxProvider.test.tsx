import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Inbox, OnlineApi, Profile } from '../lib/onlineTypes';
import type { PartyApi } from '../lib/partyTypes';
import { PartyProvider } from '../party/context';
import { deferred, fakeOnline, fakeParty } from '../test/helpers';
import { InboxProvider, useInbox } from './InboxProvider';
import { OnlineProvider, useOnline } from './OnlineProvider';

type Handlers = Parameters<PartyApi['subscribePlayer']>[0];

const invite = (code: string): Inbox['invites'][number] => ({
  code,
  from: { playerId: 'p2', nickname: 'Kererū' },
  mode: 'duel',
  mapName: 'West',
  sentAt: '2027-01-02T08:00:00Z',
});

const profileWith = (fields: Partial<Profile>) =>
  ({ id: 'me', nickname: 'Tūī', ...fields }) as Profile;

function Probe() {
  const { inbox, refresh, dismiss } = useInbox();
  const online = useOnline();
  return (
    <>
      <p data-testid="codes">{inbox ? inbox.invites.map(({ code }) => code).join() : 'none'}</p>
      <p data-testid="waiting">
        {online.status === 'online' ? (online.profile.friendRequests ?? 'unsaid') : online.status}
      </p>
      <button onClick={refresh}>Look again</button>
      <button onClick={() => dismiss('AAA222')}>Dismiss</button>
    </>
  );
}

function setup(
  fields: Partial<Profile>,
  api: Partial<OnlineApi> = {},
  inbox: Inbox = { requests: 0, invites: [] },
) {
  const heard: Handlers[] = [];
  const stop = vi.fn();
  const subscribePlayer = vi.fn((handlers: Handlers) => {
    heard.push(handlers);
    return stop;
  });
  const getProfile = vi.fn<OnlineApi['getProfile']>(async () => profileWith(fields));
  const getInbox = vi.fn<OnlineApi['getInbox']>(async () => inbox);
  const online = fakeOnline({ getProfile, getInbox, ...api });
  const router = createMemoryRouter(
    [
      {
        element: (
          <InboxProvider>
            <Probe />
            <Outlet />
          </InboxProvider>
        ),
        children: [{ path: '/:page?', element: null }],
      },
      { path: '/party/:code', element: <p>Lobby</p> },
    ],
    { initialEntries: ['/'] },
  );
  const view = render(
    <OnlineProvider api={online}>
      <PartyProvider api={fakeParty({ subscribePlayer })}>
        <RouterProvider router={router} />
      </PartyProvider>
    </OnlineProvider>,
  );
  const open = (path: string) => act(() => router.navigate(path));
  /** What the player's topic says. */
  const say = (tell: (handlers: Handlers) => void) => act(async () => tell(heard.at(-1)!));
  return {
    ...view,
    getInbox,
    getProfile: api.getProfile ?? getProfile,
    subscribePlayer,
    stop,
    open,
    say,
    user: userEvent.setup(),
  };
}

const codes = () => screen.getByTestId('codes');

function showTab(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  return act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('InboxProvider: a player with friends', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('listens on their own topic and fetches the inbox at once', async () => {
    const { subscribePlayer } = setup(
      { friends: 1 },
      {},
      { requests: 0, invites: [invite('AAA222')] },
    );

    await waitFor(() => expect(codes()).toHaveTextContent('AAA222'));
    expect(subscribePlayer).toHaveBeenCalledOnce();
  });

  it('fetches the inbox on every inbox event', async () => {
    const { getInbox, say } = setup({ friends: 1 });
    await waitFor(() => expect(codes()).toHaveTextContent(''));
    const before = getInbox.mock.calls.length;

    getInbox.mockResolvedValue({ requests: 0, invites: [invite('BBB333')] });
    await say((handlers) => handlers.onInbox?.());

    expect(codes()).toHaveTextContent('BBB333');
    expect(getInbox).toHaveBeenCalledTimes(before + 1);
  });

  it('looks again each minute while an invitation is held, as it ends by itself, and then no more', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { getInbox } = setup(
        { friends: 1 },
        {},
        { requests: 0, invites: [invite('AAA222')] },
      );
      await waitFor(() => expect(codes()).toHaveTextContent('AAA222'));
      const before = getInbox.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(getInbox).toHaveBeenCalledTimes(before + 1);
      expect(codes()).toHaveTextContent('AAA222');

      // It is 10 minutes old, or its party has closed, and this page was not told.
      getInbox.mockResolvedValue({ requests: 0, invites: [] });
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(codes()).toBeEmptyDOMElement();
      await act(() => vi.advanceTimersByTimeAsync(300_000));
      expect(getInbox).toHaveBeenCalledTimes(before + 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops an invitation ten minutes after it came, also when the server cannot be asked', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { getInbox } = setup(
        { friends: 1 },
        {},
        { requests: 2, invites: [invite('AAA222')] },
      );
      await waitFor(() => expect(codes()).toHaveTextContent('AAA222'));
      getInbox.mockRejectedValue(new Error('lost'));
      await act(() => vi.advanceTimersByTimeAsync(9 * 60_000));
      expect(codes()).toHaveTextContent('AAA222');
      await act(() => vi.advanceTimersByTimeAsync(61_000));
      expect(codes()).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it('fetches it again on reconnecting', async () => {
    const { getInbox, say } = setup({ friends: 1 });
    await waitFor(() => expect(getInbox).toHaveBeenCalled());
    await say((handlers) => handlers.onStatus?.(true));
    const before = getInbox.mock.calls.length;

    await say((handlers) => handlers.onStatus?.(false));
    expect(getInbox).toHaveBeenCalledTimes(before);
    await say((handlers) => handlers.onStatus?.(true));

    expect(getInbox).toHaveBeenCalledTimes(before + 1);
  });

  it('fetches it again when the tab is shown again, and not when it is hidden', async () => {
    const { getInbox } = setup({ friends: 1 });
    await waitFor(() => expect(getInbox).toHaveBeenCalledOnce());

    await showTab('hidden');
    expect(getInbox).toHaveBeenCalledOnce();
    await showTab('visible');

    expect(getInbox).toHaveBeenCalledTimes(2);
  });

  it('keeps one subscription across ten page changes', async () => {
    const { subscribePlayer, stop, open, getInbox } = setup({ friends: 3 });
    await waitFor(() => expect(getInbox).toHaveBeenCalled());

    for (let page = 1; page <= 10; page += 1) await open(`/${page}`);

    expect(subscribePlayer).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
    expect(getInbox).toHaveBeenCalledOnce();
  });

  it('stops listening on a screen without the header, and fetches again on the way out', async () => {
    const { subscribePlayer, stop, open, getInbox } = setup({ friends: 1 });
    await waitFor(() => expect(getInbox).toHaveBeenCalledOnce());

    await open('/party/ABC234');
    expect(stop).toHaveBeenCalledOnce();
    await showTab('visible');
    expect(getInbox).toHaveBeenCalledOnce();

    await open('/');
    await waitFor(() => expect(getInbox).toHaveBeenCalledTimes(2));
    expect(subscribePlayer).toHaveBeenCalledTimes(2);
  });

  it('keeps the newest answer when an older one arrives late', async () => {
    const old = deferred<Inbox>();
    const { getInbox, say } = setup({ friends: 1 }, {});
    await waitFor(() => expect(getInbox).toHaveBeenCalled());
    getInbox.mockReturnValueOnce(old.promise);
    await say((handlers) => handlers.onInbox?.());
    getInbox.mockResolvedValue({ requests: 0, invites: [invite('NEW444')] });
    await say((handlers) => handlers.onInbox?.());

    await act(async () => old.resolve({ requests: 0, invites: [invite('OLD555')] }));

    expect(codes()).toHaveTextContent('NEW444');
  });

  it('takes a dismissed invitation away at once, and then what the server says', async () => {
    const answer = deferred<Inbox>();
    const dismissInvite = vi.fn(() => answer.promise);
    const { user } = setup(
      { friends: 1 },
      { dismissInvite },
      { requests: 0, invites: [invite('AAA222'), invite('BBB333')] },
    );
    await waitFor(() => expect(codes()).toHaveTextContent('AAA222,BBB333'));

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(dismissInvite).toHaveBeenCalledWith('AAA222');
    expect(codes()).toHaveTextContent(/^BBB333$/);
    await act(async () => answer.resolve({ requests: 0, invites: [] }));
    expect(codes()).toBeEmptyDOMElement();
  });

  it('fetches the inbox and the profile when asked to look again', async () => {
    const { user, getInbox, getProfile } = setup({ friends: 1 });
    await waitFor(() => expect(getInbox).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('button', { name: 'Look again' }));

    expect(getInbox).toHaveBeenCalledTimes(2);
    expect(getProfile).toHaveBeenCalledTimes(2);
  });
});

describe('InboxProvider: a player with no friends', () => {
  it('opens no channel and fetches no inbox', async () => {
    const { subscribePlayer, getInbox, open } = setup({ friends: 0, friendRequests: 0 });
    await waitFor(() => expect(screen.getByTestId('waiting')).toHaveTextContent('0'));

    await open('/play');

    expect(subscribePlayer).not.toHaveBeenCalled();
    expect(getInbox).not.toHaveBeenCalled();
    expect(codes()).toHaveTextContent('none');
  });

  it('sees a new request at the next page they open, from the profile', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(profileWith({ friends: 0, friendRequests: 0 }))
      .mockResolvedValue(profileWith({ friends: 0, friendRequests: 2 }));
    const { open } = setup({}, { getProfile });
    await waitFor(() => expect(screen.getByTestId('waiting')).toHaveTextContent('0'));
    expect(getProfile).toHaveBeenCalledOnce();

    await open('/play');

    await waitFor(() => expect(screen.getByTestId('waiting')).toHaveTextContent('2'));
  });

  it('starts to listen once the profile says they have a friend', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(profileWith({ friends: 0 }))
      .mockResolvedValue(profileWith({ friends: 1 }));
    const { open, subscribePlayer } = setup({}, { getProfile });
    await waitFor(() => expect(screen.getByTestId('waiting')).toHaveTextContent('unsaid'));

    await open('/play');

    await waitFor(() => expect(subscribePlayer).toHaveBeenCalledOnce());
  });
});

describe('InboxProvider: the Phase 3 server', () => {
  it('never asks when the profile has none of the new fields', async () => {
    const { subscribePlayer, getInbox, getProfile, open } = setup({});
    await waitFor(() => expect(screen.getByTestId('waiting')).toHaveTextContent('unsaid'));

    await open('/play');
    await open('/daily');
    await showTab('visible');

    expect(subscribePlayer).not.toHaveBeenCalled();
    expect(getInbox).not.toHaveBeenCalled();
    expect(getProfile).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});
