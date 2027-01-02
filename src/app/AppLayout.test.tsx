import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Inbox, OnlineApi, Profile } from '../lib/onlineTypes';
import { OnlineProvider } from '../online/OnlineProvider';
import { PartyProvider } from '../party/context';
import { fakeOnline, fakeParty } from '../test/helpers';
import { AppLayout } from './AppLayout';
import { forgetRequestsHeard } from './requestsHeard';

function setup(fields: Partial<Profile>, inbox?: Inbox) {
  const getInbox = vi.fn<OnlineApi['getInbox']>(async () => inbox ?? { requests: 0, invites: [] });
  const subscribePlayer = vi.fn(() => () => {});
  const online = fakeOnline({
    getProfile: async () => ({ id: 'me', nickname: 'Tūī', ...fields }) as Profile,
    getInbox,
  });
  const router = createMemoryRouter(
    [
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: <h1>Home</h1> },
          { path: '/friends', element: <h1>Friends page</h1> },
        ],
      },
      // Outside the layout, as the game screen and a party are.
      { path: '/game', element: <h1>Game</h1> },
    ],
    { initialEntries: ['/'] },
  );
  render(
    <OnlineProvider api={online}>
      <PartyProvider api={fakeParty({ subscribePlayer })}>
        <RouterProvider router={router} />
      </PartyProvider>
    </OnlineProvider>,
  );
  return { router, getInbox, subscribePlayer, user: userEvent.setup() };
}

const header = () => within(screen.getByRole('banner'));

describe('AppLayout: friend requests in the header', () => {
  beforeEach(forgetRequestsHeard);

  it.each([
    [1, '1 friend request'],
    [2, '2 friend requests'],
  ])('shows %i beside the nickname, in words for a screen reader', async (count, words) => {
    const { router, user } = setup({ friends: 0, friendRequests: count });

    const link = await screen.findByRole('link', { name: words });
    expect(header().getByRole('navigation')).toContainElement(link);
    expect(within(link).getByText(String(count))).toHaveAttribute('aria-hidden', 'true');
    expect(link.previousElementSibling).toContainElement(screen.getByTestId('nav-profile'));

    await user.click(link);

    await waitFor(() => expect(router.state.location.pathname).toBe('/friends'));
  });

  it('counts what the inbox says, for a player with friends', async () => {
    setup({ friends: 2, friendRequests: 1 }, { requests: 3, invites: [] });

    expect(await screen.findByRole('link', { name: '3 friend requests' })).toBeInTheDocument();
  });

  it('reads out a request that comes while the page is open, and none that was there', async () => {
    let tell = () => {};
    const { getInbox, subscribePlayer } = setup(
      { friends: 2, friendRequests: 1 },
      { requests: 1, invites: [] },
    );
    await screen.findByRole('link', { name: '1 friend request' });
    await waitFor(() => expect(getInbox).toHaveBeenCalled());
    const handlers = subscribePlayer.mock.calls[0] as unknown as [{ onInbox(): void }];
    tell = () => handlers[0].onInbox();
    const news = screen.getByTestId('request-news');
    expect(news).toHaveAttribute('aria-live', 'polite');
    expect(news).toBeEmptyDOMElement();

    getInbox.mockResolvedValue({ requests: 2, invites: [] });
    await act(async () => tell());
    expect(screen.getByTestId('request-news')).toBe(news);
    expect(news).toHaveTextContent(/^New friend request\. 2 are waiting\.$/);

    getInbox.mockResolvedValue({ requests: 0, invites: [] });
    await act(async () => tell());
    expect(news).toBeEmptyDOMElement();
    getInbox.mockResolvedValue({ requests: 1, invites: [] });
    await act(async () => tell());
    expect(news).toHaveTextContent(/^New friend request\.$/);
  });

  it('does not read out a request again after a game, but does one that is new', async () => {
    const { router, getInbox, subscribePlayer } = setup(
      { friends: 2, friendRequests: 1 },
      { requests: 2, invites: [] },
    );
    await screen.findByRole('link', { name: '2 friend requests' });
    expect(screen.getByTestId('request-news')).toHaveTextContent(/^New friend request\./);

    // The profile still says 1 on the way back, until the inbox answers.
    await act(() => router.navigate('/game'));
    await act(() => router.navigate('/'));
    await screen.findByRole('link', { name: '2 friend requests' });
    const news = screen.getByTestId('request-news');
    expect(news).toBeEmptyDOMElement();

    getInbox.mockResolvedValue({ requests: 3, invites: [] });
    const calls = subscribePlayer.mock.calls as unknown as [{ onInbox(): void }][];
    await act(async () => calls.at(-1)![0].onInbox());
    expect(news).toHaveTextContent(/^New friend request\. 3 are waiting\.$/);
  });

  it('reads out a request that came during a game', async () => {
    const { router, getInbox } = setup(
      { friends: 2, friendRequests: 1 },
      { requests: 1, invites: [] },
    );
    await screen.findByRole('link', { name: '1 friend request' });
    await waitFor(() => expect(getInbox).toHaveBeenCalled());

    await act(() => router.navigate('/game'));
    getInbox.mockResolvedValue({ requests: 2, invites: [] });
    await act(() => router.navigate('/'));

    await screen.findByRole('link', { name: '2 friend requests' });
    expect(screen.getByTestId('request-news')).toHaveTextContent(
      /^New friend request\. 2 are waiting\.$/,
    );
  });

  it('shows no count when nothing is waiting', async () => {
    const { getInbox } = setup({ friends: 2, friendRequests: 0 });
    await waitFor(() => expect(getInbox).toHaveBeenCalled());

    expect(screen.queryByRole('link', { name: /friend request/ })).not.toBeInTheDocument();
  });

  it('puts the invitation notice under the header', async () => {
    setup(
      { friends: 1 },
      {
        requests: 0,
        invites: [
          {
            code: 'ABC234',
            from: { playerId: 'p2', nickname: 'Kererū' },
            mode: 'duel',
            mapName: 'West',
            sentAt: '2027-01-02T08:00:00Z',
          },
        ],
      },
    );

    const notice = await screen.findByTestId('inbox-notice');

    expect(screen.getByRole('banner').nextElementSibling).toBe(notice);
  });

  it('has a way to the friends page in the footer', async () => {
    const { router, user } = setup({ friends: 0, friendRequests: 0 });

    await user.click(await screen.findByRole('link', { name: 'Friends' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/friends'));
  });

  it('shows and asks nothing of friends for a profile from the Phase 3 server', async () => {
    const { getInbox, subscribePlayer } = setup({});
    await screen.findByTestId('nav-profile');

    expect(screen.queryByRole('link', { name: /friend/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(getInbox).not.toHaveBeenCalled();
    expect(subscribePlayer).not.toHaveBeenCalled();
  });
});
