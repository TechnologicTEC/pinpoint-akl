import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppLayout } from '../../app/AppLayout';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { AccountProvider, type AccountApi } from '../../online/account';
import { OnlineProvider, useOnline } from '../../online/OnlineProvider';
import { PartyProvider } from '../../party/context';
import { fakeOnline, fakeParty } from '../../test/helpers';
import { ProfilePage } from './ProfilePage';

const profile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'me',
  nickname: 'Tūī',
  avatar: 3,
  xp: 250,
  level: 3,
  bestStreak: 7,
  dailyStreak: 2,
  gamesPlayed: 12,
  bestScore: 21480,
  badges: [
    {
      slug: 'first_game',
      name: 'First game',
      description: 'Finish a game.',
      awardedAt: '2026-12-30T01:00:00Z',
    },
  ],
  isMe: true,
  isAdmin: false,
  createdAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

const other = profile({ id: 'them', nickname: 'Kākā', isMe: false });

// What a server of Phase 4 says besides.
const ranked = {
  rating: 1124,
  division: 'gold',
  medals: { gold: 2, silver: 1, bronze: 14 },
  friendship: null,
  isGuest: true,
  friends: 3,
  friendRequests: 0,
} satisfies Partial<Profile>;

/** A server with the caller and one other player. */
function server(overrides: Partial<OnlineApi> = {}) {
  return fakeOnline({
    getProfile: (id) => {
      if (id === undefined) return Promise.resolve(profile());
      if (id === 'them') return Promise.resolve(other);
      return Promise.reject(new GameError('not_allowed'));
    },
    myGames: () => Promise.resolve([]),
    getInbox: () => Promise.resolve({ requests: 0, invites: [] }),
    ...overrides,
  });
}

/** Fetches the caller's profile again, as the site does when a new guest takes their place. */
function Refresh() {
  return <button onClick={useOnline().refreshProfile}>Refresh</button>;
}

function renderAt(
  path: string,
  api: OnlineApi | null = server(),
  account: AccountApi | null = null,
) {
  render(
    <OnlineProvider api={api}>
      <AccountProvider api={account}>
        <PartyProvider api={fakeParty()}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="/profile/:id?" element={<ProfilePage />} />
              </Route>
            </Routes>
            <Link to="/profile/them">To the other player</Link>
            <Refresh />
          </MemoryRouter>
        </PartyProvider>
      </AccountProvider>
    </OnlineProvider>,
  );
  return userEvent.setup();
}

const nickname = (name: string) => screen.findByRole('heading', { level: 2, name });

/** The figure beside a label in the list of numbers. */
function stat(label: string) {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling;
}

describe('ProfilePage', () => {
  it('shows the caller their level, numbers and badges', async () => {
    renderAt('/profile');

    expect(await nickname('Tūī')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
    expect(screen.getByText('Level 3')).toBeInTheDocument();
    expect(stat('XP')).toHaveTextContent('250');
    expect(stat('Games played')).toHaveTextContent('12');
    expect(stat('Best score')).toHaveTextContent('21,480');
    expect(stat('Best suburb streak')).toHaveTextContent('7');
    expect(stat('Daily streak')).toHaveTextContent('2 days');
    expect(screen.getByRole('list', { name: 'Badges' })).toHaveTextContent('Earned 30 Dec 2026');
  });

  it('draws the way to the next level as a progress bar', async () => {
    renderAt('/profile');

    const bar = await screen.findByRole('progressbar', { name: 'Progress to level 4' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(bar).toHaveAttribute('aria-valuemax', '250');
    expect(bar).toHaveAttribute('aria-valuetext', '50 of 250 XP');
    expect(screen.getByText('50 of 250 XP to level 4')).toBeInTheDocument();
  });

  it('counts a daily streak of one in the singular', async () => {
    renderAt(
      '/profile',
      server({ getProfile: () => Promise.resolve(profile({ dailyStreak: 1 })) }),
    );
    await nickname('Tūī');
    expect(stat('Daily streak')).toHaveTextContent(/^1 day$/);
  });

  it('gives the caller the nickname form, the note about guests and their games', async () => {
    renderAt('/profile');
    await nickname('Tūī');

    expect(screen.getByTestId('nickname-input')).toHaveValue('Tūī');
    expect(screen.getByTestId('nickname-save')).toBeInTheDocument();
    expect(screen.getByText(/guest.*progress lives in this browser/)).toBeInTheDocument();
    expect(await screen.findByText(/No games yet/)).toBeInTheDocument();
  });

  it('shows a new nickname on the page and in the header at once', async () => {
    const getProfile = vi.fn(() => Promise.resolve(profile()));
    const user = renderAt(
      '/profile',
      server({
        getProfile,
        setNickname: (name) => Promise.resolve(profile({ nickname: name })),
      }),
    );
    await nickname('Tūī');
    expect(screen.getByTestId('nav-profile')).toHaveTextContent('Tūī');
    const fetched = getProfile.mock.calls.length;

    await user.clear(screen.getByTestId('nickname-input'));
    await user.type(screen.getByTestId('nickname-input'), 'Ruru');
    await user.click(screen.getByTestId('nickname-save'));

    expect(screen.getByTestId('nav-profile')).toHaveTextContent('Ruru');
    expect(await nickname('Ruru')).toBeInTheDocument();
    // The answer to the rename is the new profile, so nothing is fetched again.
    expect(getProfile).toHaveBeenCalledTimes(fetched);
  });

  it('shows another player without the form and the games', async () => {
    const myGames = vi.fn<OnlineApi['myGames']>();
    renderAt('/profile/them', server({ myGames }));

    expect(await nickname('Kākā')).toBeInTheDocument();
    expect(stat('Games played')).toHaveTextContent('12');
    expect(screen.getByRole('list', { name: 'Badges' })).toBeInTheDocument();
    expect(screen.queryByTestId('nickname-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nickname-save')).not.toBeInTheDocument();
    expect(screen.queryByText(/lives in this browser/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('game-list')).not.toBeInTheDocument();
    expect(myGames).not.toHaveBeenCalled();
  });

  it('shows the rating, the division and the medals', async () => {
    renderAt('/profile', server({ getProfile: () => Promise.resolve(profile(ranked)) }));
    await nickname('Tūī');

    expect(stat('Rating')).toHaveTextContent('1,124');
    expect(stat('Division')).toHaveTextContent('Gold');
    const medals = screen.getByRole('list', { name: 'Suburb medals' });
    expect(within(medals).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '2 gold',
      '1 silver',
      '14 bronze',
    ]);
    expect(screen.getByRole('link', { name: 'See your suburb map' })).toHaveAttribute(
      'href',
      '/explore',
    );
  });

  it('leads the caller to their friends, and another player’s page to neither', async () => {
    const getProfile: OnlineApi['getProfile'] = (id) =>
      Promise.resolve(
        id ? { ...other, ...ranked, friendship: 'none', friends: null } : profile(ranked),
      );
    const user = renderAt('/profile', server({ getProfile }));
    await nickname('Tūī');
    expect(screen.getByRole('link', { name: 'Your friends (3)' })).toHaveAttribute(
      'href',
      '/friends',
    );
    expect(screen.queryByTestId('friend-add')).not.toBeInTheDocument();
    expect(screen.getByTestId('account-card')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'To the other player' }));
    await nickname('Kākā');

    expect(screen.getByTestId('friend-add')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Your friends/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('account-card')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See your own medals' })).toHaveAttribute(
      'href',
      '/explore',
    );
  });

  it('shows none of these when the server says nothing of them', async () => {
    renderAt('/profile');
    await nickname('Tūī');

    expect(screen.queryByText('Rating')).not.toBeInTheDocument();
    expect(screen.queryByText('Division')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Suburb medals' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Your friends/ })).not.toBeInTheDocument();
  });

  it('offers a guest to keep their progress with Google', async () => {
    const account: AccountApi = {
      googleReady: () => Promise.resolve(true),
      keepProgress: vi.fn<AccountApi['keepProgress']>().mockResolvedValue(),
      switchAccount: vi.fn<AccountApi['switchAccount']>(),
      signOut: vi.fn<AccountApi['signOut']>(),
      takeOutcome: () => Promise.resolve(null),
    };
    const api = server({ getProfile: () => Promise.resolve(profile(ranked)) });
    const user = renderAt('/profile', api, account);

    await user.click(await screen.findByTestId('account-keep'));

    expect(account.keepProgress).toHaveBeenCalledOnce();
  });

  it('starts again when the player has become a new guest', async () => {
    let me = profile();
    const api = server({ getProfile: () => Promise.resolve(me) });
    const user = renderAt('/profile', api);
    await nickname('Tūī');

    me = profile({ id: 'guest', nickname: 'Ruru' });
    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(await nickname('Ruru')).toBeInTheDocument();
    expect(screen.getByTestId('nickname-input')).toHaveValue('Ruru');
  });

  it('starts again when another address is opened', async () => {
    const user = renderAt('/profile');
    await nickname('Tūī');

    await user.click(screen.getByRole('link', { name: 'To the other player' }));

    expect(await nickname('Kākā')).toBeInTheDocument();
    expect(screen.queryByTestId('nickname-input')).not.toBeInTheDocument();
  });

  it('says there is no player at an address the server does not know', async () => {
    renderAt('/profile/nobody');

    expect(await screen.findByRole('alert')).toHaveTextContent('No player at that address.');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('says it is loading until the profile arrives', async () => {
    renderAt(
      '/profile/them',
      server({
        getProfile: (id) => (id ? new Promise(() => {}) : Promise.resolve(profile())),
      }),
    );

    expect(await screen.findByText('Loading profile…')).toHaveAttribute('role', 'status');
  });

  it('offers another go when the profile does not load', async () => {
    let fail = true;
    const user = renderAt(
      '/profile/them',
      server({
        getProfile: (id) => {
          if (!id) return Promise.resolve(profile());
          if (!fail) return Promise.resolve(other);
          fail = false;
          return Promise.reject(new GameError('server_unavailable'));
        },
      }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The profile didn’t load.');
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await nickname('Kākā')).toBeInTheDocument();
  });

  it('says it needs the server when there is none', () => {
    renderAt('/profile', null);

    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });
});
