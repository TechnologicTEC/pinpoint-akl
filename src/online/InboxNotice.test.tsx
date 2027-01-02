import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/context';
import { PartyPage } from '../features/party/PartyPage';
import type { Inbox, OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { PartyProvider } from '../party/context';
import { fakeApi, fakeOnline, fakeParty } from '../test/helpers';
import { InboxNotice } from './InboxNotice';
import { InboxProvider } from './InboxProvider';
import { OnlineProvider } from './OnlineProvider';

type Invite = Inbox['invites'][number];

const invite = (nickname: string, code: string, minute: number, rest: Partial<Invite> = {}) => ({
  code,
  from: { playerId: code, nickname },
  mode: 'duel' as const,
  mapName: 'West',
  sentAt: `2027-01-02T08:0${minute}:00+00:00`,
  ...rest,
});

function setup(invites: Invite[], api: Partial<OnlineApi> = {}) {
  const online = fakeOnline({
    getProfile: async () => ({ id: 'me', nickname: 'Tūī', friends: 1 }) as Profile,
    getInbox: async () => ({ requests: 0, invites }),
    ...api,
  });
  const router = createMemoryRouter(
    [
      {
        element: (
          <InboxProvider>
            <h1 tabIndex={-1}>Home</h1>
            <InboxNotice />
            <Outlet />
          </InboxProvider>
        ),
        children: [{ path: '/', element: <button>Elsewhere</button> }],
      },
      { path: '/party/:code', element: <PartyPage /> },
    ],
    { initialEntries: ['/'] },
  );
  const joinLobby = vi.fn(() => Promise.reject(new GameError('unknown_lobby')));
  render(
    <ApiProvider api={fakeApi()}>
      <OnlineProvider api={online}>
        <PartyProvider api={fakeParty({ joinLobby })}>
          <RouterProvider router={router} />
        </PartyProvider>
      </OnlineProvider>
    </ApiProvider>,
  );
  return { router, joinLobby, user: userEvent.setup() };
}

const notice = () => screen.findByTestId('inbox-notice');

describe('InboxNotice', () => {
  it('says who invited you, to what, as a status with Join and Not now', async () => {
    setup([invite('Kererū', 'ABC234', 1)]);

    const shown = await notice();

    expect(shown).toHaveAttribute('role', 'status');
    expect(shown).toHaveTextContent('Kererū invited you to a party: Duel on West.');
    expect(shown).not.toHaveTextContent('more');
    expect(screen.getByRole('link', { name: 'Join' })).toHaveAttribute('href', '/party/ABC234');
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('shows the newest first, one at a time, and how many more there are', async () => {
    setup([
      invite('Older', 'AAA222', 1),
      invite('Newest', 'CCC444', 3, { mode: 'team_duel', mapName: 'All Auckland' }),
      invite('Middle', 'BBB333', 2),
    ]);

    const shown = await notice();

    expect(shown).toHaveTextContent('Newest invited you to a party: Team Duel on All Auckland.');
    expect(shown).toHaveTextContent('and 2 more');
    expect(shown).not.toHaveTextContent('Middle');
    expect(shown).not.toHaveTextContent('Older');
  });

  it('does not take the focus', async () => {
    setup([invite('Kererū', 'ABC234', 1)]);

    await notice();

    expect(document.body).toHaveFocus();
  });

  it('puts the next one up on Not now, and keeps the focus on the button', async () => {
    const dismissInvite = vi.fn(async () => ({
      requests: 0,
      invites: [invite('Older', 'AAA222', 1)],
    }));
    const { user } = setup([invite('Older', 'AAA222', 1), invite('Newer', 'BBB333', 2)], {
      dismissInvite,
    });
    await notice();

    await user.click(screen.getByRole('button', { name: 'Not now' }));

    expect(dismissInvite).toHaveBeenCalledWith('BBB333');
    expect(await notice()).toHaveTextContent('Older invited you');
    expect(screen.getByRole('button', { name: 'Not now' })).toHaveFocus();
  });

  it('goes with the last one, and the focus goes to the heading', async () => {
    const { user } = setup([invite('Kererū', 'ABC234', 1)], {
      dismissInvite: async () => ({ requests: 0, invites: [] }),
    });
    await notice();

    await user.click(screen.getByRole('button', { name: 'Not now' }));

    await waitFor(() => expect(screen.queryByTestId('inbox-notice')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    // The region stays, empty, so that the next invitation is read out.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('leads to the party page, which says for itself when the invitation has gone', async () => {
    const { user, router, joinLobby } = setup([invite('Kererū', 'ABC234', 1)]);
    await notice();

    await user.click(screen.getByRole('link', { name: 'Join' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No party has that code. Check it with whoever invited you.',
    );
    expect(router.state.location.pathname).toBe('/party/ABC234');
    expect(joinLobby).toHaveBeenCalledWith('ABC234');
  });
});
