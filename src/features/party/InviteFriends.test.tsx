import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Friends, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameErrorCode } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { fakeOnline } from '../../test/helpers';
import { InviteFriends } from './InviteFriends';
import { AS_HOST, member } from './testState';

const friend = (playerId: string, nickname: string): Friends['friends'][number] => ({
  playerId,
  nickname,
  level: 3,
  rating: 1000,
  division: 'silver',
});

// p2, Kererū, is in the lobby.
const FRIENDS: Friends = {
  friends: [friend('p2', 'Kererū'), friend('p8', 'Weka'), friend('p9', 'Kākā')],
  incoming: [],
  outgoing: [],
};

async function setup({
  fields = { friends: 3 },
  friends = FRIENDS,
  api = {},
  ranked = false,
}: {
  fields?: Partial<Profile>;
  friends?: Friends;
  api?: Partial<OnlineApi>;
  ranked?: boolean;
} = {}) {
  const getFriends = vi.fn<OnlineApi['getFriends']>(async () => friends);
  const friendInvite = vi.fn<OnlineApi['friendInvite']>(async () => {});
  const online = fakeOnline({
    getProfile: async () => ({ id: 'p1', nickname: 'Tūī', ...fields }) as Profile,
    getFriends,
    friendInvite,
    ...api,
  });
  const page = (members: typeof AS_HOST) => (
    <OnlineProvider api={online}>
      <RouterProvider
        router={createMemoryRouter([
          { path: '/', element: <InviteFriends ranked={ranked} members={members} /> },
        ])}
      />
    </OnlineProvider>
  );
  const view = render(page(AS_HOST));
  await act(async () => {}); // signed in, and the friends fetched
  return { ...view, getFriends, friendInvite };
}

const invites = () => screen.queryAllByTestId('invite-friend');
const press = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element);
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('InviteFriends', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists the friends who are not in the lobby, each with Invite', async () => {
    await setup();

    expect(screen.getByRole('heading', { name: 'Invite friends' })).toBeInTheDocument();
    expect(screen.queryByText('Kererū')).not.toBeInTheDocument();
    expect(invites()).toHaveLength(2);
    expect(invites()[0]).toHaveAccessibleName('Invite Weka');
    expect(invites()[1]).toHaveAccessibleName('Invite Kākā');
  });

  it('says "Invited" for 30 s, and keeps the focus there', async () => {
    vi.useFakeTimers();
    const { friendInvite } = await setup();
    const button = invites()[0];
    button.focus();

    await press(button);

    expect(friendInvite).toHaveBeenCalledWith('p8');
    expect(button).toHaveAccessibleName('Invited Weka');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Invited Weka.');
    expect(invites()[1]).toHaveAccessibleName('Invite Kākā');

    await wait(29_000);
    await press(button);
    expect(friendInvite).toHaveBeenCalledOnce();

    await wait(1_000);
    expect(button).toHaveAccessibleName('Invite Weka');
    expect(button).not.toHaveAttribute('aria-disabled');
    await press(button);
    expect(friendInvite).toHaveBeenCalledTimes(2);
  });

  it.each<[GameErrorCode, string]>([
    // By the player or by another member of the party, and perhaps before this page was opened.
    ['rate_limited', 'They were invited a moment ago. Try again in 30 seconds.'],
    ['lobby_full', 'That party is full.'],
    ['not_in_lobby', 'You’re no longer in that party.'],
    ['unknown_player', 'They’re no longer on your friends list.'],
  ])('explains %s', async (code, words) => {
    await setup({ api: { friendInvite: () => Promise.reject(new GameError(code)) } });

    await press(invites()[0]);

    expect(screen.getByRole('alert')).toHaveTextContent(words);
    expect(invites()[0]).toHaveAccessibleName('Invite Weka');
  });

  it('links to the friends page when you have none', async () => {
    await setup({ fields: { friends: 0 }, friends: { ...FRIENDS, friends: [] } });

    expect(screen.getByRole('link', { name: 'Add friends' })).toHaveAttribute('href', '/friends');
    expect(invites()).toHaveLength(0);
  });

  it('says when all your friends are here', async () => {
    await setup({ friends: { ...FRIENDS, friends: [friend('p2', 'Kererū')] } });

    expect(screen.getByText('Your friends are all here.')).toBeInTheDocument();
    expect(invites()).toHaveLength(0);
  });

  it('offers to try again when the friends did not load', async () => {
    const getFriends = vi
      .fn<OnlineApi['getFriends']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(FRIENDS);
    await setup({ api: { getFriends } });

    expect(screen.getByRole('alert')).toHaveTextContent('Your friends didn’t load.');
    await press(screen.getByRole('button', { name: 'Try again' }));

    expect(invites()).toHaveLength(2);
  });

  it('shows nothing and asks nothing in a ranked lobby', async () => {
    const { container, getFriends } = await setup({ ranked: true });

    expect(container).toBeEmptyDOMElement();
    expect(getFriends).not.toHaveBeenCalled();
  });

  it('shows nothing and asks nothing on the Phase 3 server', async () => {
    const { container, getFriends } = await setup({ fields: {} });

    expect(container).toBeEmptyDOMElement();
    expect(getFriends).not.toHaveBeenCalled();
  });

  it('drops a friend from the list when they join', async () => {
    const members = [...AS_HOST, member(8, { nickname: 'Weka' })];
    const online = fakeOnline({
      getProfile: async () => ({ id: 'p1', friends: 3 }) as Profile,
      getFriends: async () => FRIENDS,
    });
    let join = () => {};
    function Page() {
      const [shown, setShown] = useState(AS_HOST);
      join = () => setShown(members);
      return <InviteFriends members={shown} />;
    }
    render(
      <OnlineProvider api={online}>
        <RouterProvider router={createMemoryRouter([{ path: '/', element: <Page /> }])} />
      </OnlineProvider>,
    );
    await act(async () => {});
    expect(invites()).toHaveLength(2);

    act(() => join());

    expect(invites()).toHaveLength(1);
    expect(invites()[0]).toHaveAccessibleName('Invite Kākā');
  });
});
