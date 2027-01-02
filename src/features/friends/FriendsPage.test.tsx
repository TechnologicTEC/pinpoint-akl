import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Friends, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { InboxProvider } from '../../online/InboxProvider';
import { OnlineProvider } from '../../online/OnlineProvider';
import { PartyProvider } from '../../party/context';
import { fakeOnline, fakeParty } from '../../test/helpers';
import { FriendsPage } from './FriendsPage';

const NOBODY: Friends = { friends: [], incoming: [], outgoing: [] };
const SOME: Friends = {
  friends: [
    { playerId: 'p2', nickname: 'Kererū', level: 3, rating: 1000, division: 'silver' },
    { playerId: 'p3', nickname: 'Pīwakawaka', level: 12, rating: 1350, division: 'platinum' },
  ],
  incoming: [{ playerId: 'p4', nickname: 'Weka', level: 2, askedAt: '2027-01-02T08:00:00Z' }],
  outgoing: [{ playerId: 'p5', nickname: 'Kākā', askedAt: '2027-01-02T08:00:00Z' }],
};

function setup(friends: Friends = SOME, api: Partial<OnlineApi> = {}) {
  const getFriends = vi.fn<OnlineApi['getFriends']>(async () => friends);
  const online = fakeOnline({
    getProfile: async () =>
      ({ id: 'me', nickname: 'Tūī', rating: 1_000, friends: 0, friendRequests: 0 }) as Profile,
    getFriends,
    ...api,
  });
  const router = createMemoryRouter([{ path: '/friends', element: <FriendsPage /> }], {
    initialEntries: ['/friends'],
  });
  render(
    <OnlineProvider api={online}>
      <PartyProvider api={fakeParty()}>
        <RouterProvider router={router} />
      </PartyProvider>
    </OnlineProvider>,
  );
  return { getFriends, user: userEvent.setup() };
}

const section = (name: string) => within(screen.getByRole('region', { name }));
const loaded = () => screen.findByRole('region', { name: 'Your friends' });

describe('FriendsPage', () => {
  it('has its one heading and the field to add by nickname', async () => {
    setup();
    await loaded();

    expect(screen.getByRole('heading', { level: 1, name: 'Friends' })).toBeInTheDocument();
    expect(screen.getByTestId('friend-name')).toBeInTheDocument();
    expect(screen.getByTestId('friend-send')).toBeInTheDocument();
  });

  it('lists your friends with level and division, linking to their profiles', async () => {
    setup();
    await loaded();

    const rows = section('Your friends').getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Level 3');
    expect(rows[0]).toHaveTextContent('Silver');
    expect(rows[1]).toHaveTextContent('Level 12');
    expect(rows[1]).toHaveTextContent('Platinum');
    expect(within(rows[0]).getByRole('link', { name: 'Kererū' })).toHaveAttribute(
      'href',
      '/profile/p2',
    );
  });

  it.each([
    ['Accept', true],
    ['Decline', false],
  ])('answers a request to you with %s', async (word, accept) => {
    const friendAnswer = vi.fn(async () => ({ ...SOME, incoming: [] }));
    const { user } = setup(SOME, { friendAnswer });
    await loaded();
    expect(section('Requests to you').getByText('Level 2')).toBeInTheDocument();

    await user.click(section('Requests to you').getByRole('button', { name: `${word} Weka` }));

    expect(friendAnswer).toHaveBeenCalledWith('p4', accept);
    expect(section('Requests to you').queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Requests to you' })).toHaveFocus();
  });

  it.each(['Accept', 'Decline'])('shows that it is busy on the button pressed: %s', async (word) => {
    const { user } = setup(SOME, { friendAnswer: () => new Promise(() => {}) });
    await loaded();
    const button = (name: string) =>
      section('Requests to you').getByRole('button', { name: `${name} Weka` });

    await user.click(button(word));

    expect(button(word)).toHaveAttribute('aria-busy', 'true');
    expect(button(word === 'Accept' ? 'Decline' : 'Accept')).not.toHaveAttribute('aria-busy');
  });

  it('asks before it removes a friend', async () => {
    const friendRemove = vi.fn(async () => ({ ...SOME, friends: [SOME.friends[1]] }));
    const { user } = setup(SOME, { friendRemove });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Remove Kererū' }));

    const question = screen.getByRole('group', { name: 'Remove Kererū from your friends?' });
    expect(friendRemove).not.toHaveBeenCalled();
    expect(within(question).getByRole('button', { name: 'Keep' })).toHaveFocus();

    await user.click(within(question).getByRole('button', { name: 'Remove' }));

    expect(friendRemove).toHaveBeenCalledWith('p2');
    expect(section('Your friends').queryByText('Kererū')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your friends' })).toHaveFocus();
    expect(screen.getByText('Kererū removed.')).toHaveAttribute('role', 'status');
  });

  it.each([['Keep'], ['Escape']])(
    'keeps the friend on %s, and gives the focus back',
    async (way) => {
      const { user } = setup();
      await loaded();
      await user.click(screen.getByRole('button', { name: 'Remove Kererū' }));

      if (way === 'Keep') await user.click(screen.getByRole('button', { name: 'Keep' }));
      else await user.keyboard('{Escape}');

      expect(screen.queryByRole('group')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remove Kererū' })).toHaveFocus();
    },
  );

  it('takes back a request you have sent', async () => {
    const friendRemove = vi.fn(async () => ({ ...SOME, outgoing: [] }));
    const { user } = setup(SOME, { friendRemove });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Take back the request to Kākā' }));

    expect(friendRemove).toHaveBeenCalledWith('p5');
    expect(section('Sent requests').queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('says what to do about each empty list', async () => {
    setup(NOBODY);
    await loaded();

    expect(
      section('Requests to you').getByText(
        'Nothing waiting. Requests from other players show up here.',
      ),
    ).toBeInTheDocument();
    expect(
      section('Your friends').getByText('No friends yet. Add one by their nickname above.'),
    ).toBeInTheDocument();
    expect(
      section('Sent requests').getByText(
        'Nothing waiting for an answer. Add someone by their nickname above.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the lists that adding by nickname answers with', async () => {
    const { user } = setup(NOBODY, {
      friendRequest: async () => ({ ...NOBODY, outgoing: SOME.outgoing }),
    });
    await loaded();

    await user.type(screen.getByTestId('friend-name'), 'Kākā');
    await user.click(screen.getByTestId('friend-send'));

    expect(section('Sent requests').getByRole('listitem')).toHaveTextContent('Kākā');
  });

  it('says so when an answer is refused, and fetches the lists again', async () => {
    const { user, getFriends } = setup(SOME, {
      friendAnswer: () => Promise.reject(new GameError('unknown_player')),
    });
    await loaded();
    getFriends.mockResolvedValue({ ...SOME, incoming: [] });

    await user.click(screen.getByRole('button', { name: 'Accept Weka' }));

    expect(section('Requests to you').getByRole('alert')).toHaveTextContent(
      'That request is no longer waiting.',
    );
    await waitFor(() =>
      expect(section('Requests to you').queryByRole('listitem')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'Requests to you' })).toHaveFocus();
  });

  it('puts a refusal with the list that it is about', async () => {
    const { user } = setup(SOME, {
      friendRemove: () => Promise.reject(new GameError('server_unavailable')),
    });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Take back the request to Kākā' }));

    expect(section('Sent requests').getByRole('alert')).toHaveTextContent(
      'The game server can’t be reached. Check your connection.',
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('says that it is loading, then offers to try again when the server cannot do it', async () => {
    // As a server from before Phase 4 does.
    const getFriends = vi
      .fn<OnlineApi['getFriends']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(SOME);
    const { user } = setup(SOME, { getFriends });

    expect(await screen.findByRole('alert')).toHaveTextContent('Your friends didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await loaded()).toBeInTheDocument();
  });

  it('needs the server', async () => {
    render(
      <OnlineProvider api={null}>
        <RouterProvider router={createMemoryRouter([{ path: '/', element: <FriendsPage /> }])} />
      </OnlineProvider>,
    );

    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });

  it('fetches the lists again when the number waiting changes under it', async () => {
    const heard: (() => void)[] = [];
    const getFriends = vi
      .fn<OnlineApi['getFriends']>()
      .mockResolvedValueOnce({ ...SOME, incoming: [] })
      .mockResolvedValue(SOME);
    const getInbox = vi
      .fn<OnlineApi['getInbox']>()
      .mockResolvedValueOnce({ requests: 0, invites: [] })
      .mockResolvedValue({ requests: 1, invites: [] });
    render(
      <OnlineProvider
        api={fakeOnline({
          getProfile: async () =>
            ({ id: 'me', nickname: 'Tūī', rating: 1_000, friends: 2, friendRequests: 0 }) as Profile,
          getFriends,
          getInbox,
        })}
      >
        <PartyProvider
          api={fakeParty({
            subscribePlayer: ({ onInbox }) => {
              heard.push(() => onInbox?.());
              return () => {};
            },
          })}
        >
          <RouterProvider
            router={createMemoryRouter([
              {
                path: '/',
                element: (
                  <InboxProvider>
                    <FriendsPage />
                  </InboxProvider>
                ),
              },
            ])}
          />
        </PartyProvider>
      </OnlineProvider>,
    );
    await loaded();
    expect(section('Requests to you').queryByRole('listitem')).not.toBeInTheDocument();

    await act(async () => heard[0]());

    await waitFor(() =>
      expect(section('Requests to you').getByRole('listitem')).toHaveTextContent('Weka'),
    );
  });
});
