import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Friends, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { InboxProvider } from '../../online/InboxProvider';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeOnline } from '../../test/helpers';
import { FriendButton } from './FriendButton';

const PLAYER = { id: 'p2', nickname: 'Kererū' };
const NOBODY: Friends = { friends: [], incoming: [], outgoing: [] };
const FRIENDS: Friends = {
  ...NOBODY,
  friends: [{ playerId: 'p2', nickname: 'Kererū', level: 3, rating: 1000, division: 'silver' }],
};

async function setup(friendship: Profile['friendship'], api: Partial<OnlineApi> = {}) {
  const getProfile = vi.fn(async () => ({ id: 'me', nickname: 'Tūī' }) as Profile);
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <InboxProvider>
          <FriendButton player={PLAYER} friendship={friendship} />
        </InboxProvider>
      ),
    },
  ]);
  const view = render(
    <OnlineProvider api={fakeOnline({ getProfile, ...api })}>
      <RouterProvider router={router} />
    </OnlineProvider>,
  );
  await act(async () => {}); // signed in
  return { ...view, getProfile, user: userEvent.setup() };
}

describe('FriendButton', () => {
  it('asks a stranger to be friends, by their nickname', async () => {
    const friendRequest = vi.fn(async () => NOBODY);
    const { user, getProfile } = await setup('none', { friendRequest });
    const add = screen.getByTestId('friend-add');
    expect(add).toHaveAccessibleName('Add friend');

    await user.click(add);

    expect(friendRequest).toHaveBeenCalledWith('Kererū');
    expect(screen.getByText('Request sent')).toHaveAttribute('role', 'status');
    expect(screen.getByText('Request sent')).toHaveFocus();
    expect(screen.queryByTestId('friend-add')).not.toBeInTheDocument();
    // The counts may have changed.
    expect(getProfile).toHaveBeenCalledTimes(2);
  });

  it('says "Friends" when asking makes them friends at once', async () => {
    const { user } = await setup('none', { friendRequest: async () => FRIENDS });

    await user.click(screen.getByTestId('friend-add'));

    expect(screen.getByText('Friends')).toBeInTheDocument();
  });

  it('accepts a request that is waiting', async () => {
    const friendAnswer = vi.fn(async () => FRIENDS);
    const { user } = await setup('asked_me', { friendAnswer });
    const accept = screen.getByTestId('friend-accept');
    expect(accept).toHaveAccessibleName('Accept friend request');

    await user.click(accept);

    expect(friendAnswer).toHaveBeenCalledWith('p2', true);
    expect(screen.getByText('Friends')).toBeInTheDocument();
  });

  it.each([
    ['friend', 'Friends'],
    ['asked', 'Request sent'],
  ] as const)('has only words for %s', async (friendship, words) => {
    await setup(friendship);

    expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([null, undefined])('shows nothing for a friendship of %s', async (friendship) => {
    const { container } = await setup(friendship);

    expect(container).toBeEmptyDOMElement();
  });

  it('says that a request to accept has gone', async () => {
    const { user } = await setup('asked_me', {
      friendAnswer: () => Promise.reject(new GameError('unknown_player')),
    });

    await user.click(screen.getByTestId('friend-accept'));

    expect(screen.getByRole('alert')).toHaveTextContent('That request is no longer waiting.');
  });

  it('stays, busy, while it asks, and says why when it is refused', async () => {
    const answer = deferred<Friends>();
    const friendRequest = vi.fn(() => answer.promise);
    const { user } = await setup('none', { friendRequest });

    await user.click(screen.getByTestId('friend-add'));
    await user.click(screen.getByTestId('friend-add'));

    expect(friendRequest).toHaveBeenCalledOnce();
    expect(screen.getByTestId('friend-add')).toHaveAttribute('aria-busy', 'true');

    await act(async () => answer.reject(new GameError('rate_limited')));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You’ve sent 20 requests in the last 24 hours. Try again later.',
      ),
    );
    expect(screen.getByTestId('friend-add')).toHaveFocus();
  });
});
