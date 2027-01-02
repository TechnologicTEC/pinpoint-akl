import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameApi, type GameHandle } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { communityMap, PLAYER } from '../maps/testMaps';
import { StreakPage } from './StreakPage';

const ONLINE = ['auckland', 'central', 'south'];
const maps = TEST_MAPS.map((map) => ({ ...map, online: ONLINE.includes(map.slug) }));
const player = (bestStreak: number) => ({ nickname: 'Tūī', bestStreak }) as Profile;
const handle = (slug: string): GameHandle => ({
  gameId: 'g-1',
  map: maps.find((map) => map.slug === slug)!,
  settings: { movement: 'move', timeLimitS: null, rounds: 0 },
  mode: 'streak',
});

function renderStreak(
  overrides: Partial<OnlineApi> | null = {},
  listMaps: GameApi['listMaps'] = async () => maps,
  address: string | { pathname: string; state: unknown } = '/streak',
) {
  const startStreak = vi
    .fn<OnlineApi['startStreak']>()
    .mockImplementation(async (slug) => handle(slug));
  const online =
    overrides && fakeOnline({ getProfile: async () => player(4), startStreak, ...overrides });
  const router = createMemoryRouter(
    [
      { path: '/streak', element: <StreakPage /> },
      { path: '/game/:gameId', element: <h1>Game screen</h1> },
    ],
    { initialEntries: [address] },
  );
  render(
    <ApiProvider api={fakeApi({ listMaps })}>
      <OnlineProvider api={online}>
        <RouterProvider router={router} />
      </OnlineProvider>
    </ApiProvider>,
  );
  return { startStreak, router, user: userEvent.setup() };
}

describe('StreakPage', () => {
  it('explains the rule in two sentences and shows the best streak', async () => {
    renderStreak();

    expect(screen.getByRole('heading', { level: 1, name: 'Suburb Streak' })).toBeInTheDocument();
    const rule = screen.getByText(/anywhere in the suburb/);
    expect(rule.textContent?.match(/\./g)).toHaveLength(2);
    expect(await screen.findByText('Your best streak: 4')).toBeInTheDocument();
  });

  it('fetches the best streak afresh, for a game finished since the site was opened', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(player(4))
      .mockResolvedValue(player(9));
    renderStreak({ getProfile });

    expect(await screen.findByText('Your best streak: 9')).toBeInTheDocument();
  });

  it('offers only the online maps, with All Auckland chosen', async () => {
    renderStreak();

    expect(await screen.findByTestId('map-card-auckland')).toHaveAttribute('aria-pressed', 'true');
    const cards = screen.getAllByTestId(/^map-card-/).map(({ dataset }) => dataset.testid);
    expect(cards).toEqual(ONLINE.map((slug) => `map-card-${slug}`));
  });

  it('starts a streak on All Auckland and opens its game', async () => {
    const { startStreak, router, user } = renderStreak();

    await screen.findByTestId('map-card-auckland');
    await user.click(screen.getByTestId('streak-start'));

    expect(startStreak).toHaveBeenCalledExactlyOnceWith('auckland');
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-1'));
  });

  it('starts a streak on the chosen map', async () => {
    const { startStreak, user } = renderStreak();

    await user.click(await screen.findByTestId('map-card-south'));
    expect(screen.getByTestId('map-card-south')).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('streak-start'));

    expect(startStreak).toHaveBeenCalledExactlyOnceWith('south');
  });

  it('starts once however fast the button is pressed', async () => {
    const answer = deferred<GameHandle>();
    const startStreak = vi.fn(() => answer.promise);
    const { user } = renderStreak({ startStreak });

    await screen.findByTestId('map-card-auckland');
    await user.dblClick(screen.getByTestId('streak-start'));

    expect(startStreak).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('streak-start')).toHaveTextContent('Starting…');
  });

  it.each([
    ['server_unavailable', 'The streak didn’t start. Try again.'],
    ['no_locations', 'The streak didn’t start: that map has no streets ready. Choose another map.'],
    ['rate_limited', 'That’s a lot of games for one day. Try again tomorrow.'],
    [
      'server_full',
      'The game server is full right now. You can still play a solo game on an official map.',
    ],
  ] as const)('says when the game does not start: %s', async (code, message) => {
    const { user } = renderStreak({ startStreak: () => Promise.reject(new GameError(code)) });

    await screen.findByTestId('map-card-auckland');
    await user.click(screen.getByTestId('streak-start'));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByTestId('streak-start')).toHaveTextContent('Start');
  });

  it('says when no map is online', async () => {
    renderStreak({}, async () => TEST_MAPS);

    expect(await screen.findByText(/No map is ready for Suburb Streak/)).toBeInTheDocument();
    expect(screen.getByTestId('streak-start')).toBeDisabled();
  });

  it('loads the maps again after a failure', async () => {
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(maps);
    const { user } = renderStreak({}, listMaps);

    expect(await screen.findByRole('alert')).toHaveTextContent('The maps didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('map-card-auckland')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it.each([
    ['the address', '/streak?map=k7m2p9qx'],
    ['the router state', { pathname: '/streak', state: { mapSlug: 'k7m2p9qx' } }],
  ])('puts a community map named in %s first and chosen', async (_where, address) => {
    const getMap = async () => communityMap({ slug: 'k7m2p9qx' });
    const { startStreak, user } = renderStreak(
      { getProfile: async () => PLAYER, getMap },
      undefined,
      address,
    );

    const first = await screen.findByTestId('map-card-k7m2p9qx');
    await screen.findByTestId('map-card-auckland');
    expect(screen.getAllByTestId(/^map-card-/)[0]).toBe(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(first).toHaveTextContent('by Kererū');
    await user.click(screen.getByTestId('streak-start'));

    expect(startStreak).toHaveBeenCalledExactlyOnceWith('k7m2p9qx');
  });

  it('says when the community map has gone, and keeps the official ones', async () => {
    renderStreak(
      {
        getProfile: async () => PLAYER,
        getMap: () => Promise.reject(new GameError('unknown_map')),
      },
      undefined,
      '/streak?map=k7m2p9qx',
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('That map can’t be played any more.');
    expect(await screen.findByTestId('map-card-auckland')).toHaveAttribute('aria-pressed', 'true');
  });

  it('needs the server', () => {
    renderStreak(null);

    expect(screen.getByRole('heading', { level: 1, name: 'Suburb Streak' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
    expect(screen.queryByTestId('streak-start')).not.toBeInTheDocument();
  });
});
