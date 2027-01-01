import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { Leaderboard, LeaderboardEntry, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameApi, type MapInfo } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { LeaderboardsPage } from './LeaderboardsPage';

/** The test maps, with the named ones online. */
const mapsWithOnline = (...slugs: string[]): MapInfo[] =>
  TEST_MAPS.map((map) => ({ ...map, online: slugs.includes(map.slug) }));

const MAPS = mapsWithOnline('auckland', 'central', 'west');

const entry = (overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
  rank: 1,
  playerId: 'p1',
  nickname: 'Kākā',
  level: 4,
  totalScore: 21480,
  finishedAt: '2026-12-30T01:00:00Z',
  isMe: false,
  ...overrides,
});

const board = (entries: LeaderboardEntry[] = [], me: Leaderboard['me'] = null): Leaderboard => ({
  entries,
  me,
});

/** A board of one player, to tell one answer from another. */
const boardOf = (nickname: string) => board([entry({ nickname })]);

function Address() {
  return <p data-testid="address">{useLocation().search}</p>;
}

function renderPage({
  path = '/leaderboards',
  leaderboard = () => Promise.resolve(board([entry()])),
  listMaps = () => Promise.resolve(MAPS),
  server = true,
}: {
  path?: string;
  leaderboard?: OnlineApi['leaderboard'];
  listMaps?: GameApi['listMaps'];
  server?: boolean;
} = {}) {
  const online = fakeOnline({
    getProfile: () => Promise.resolve({ nickname: 'Tūī' } as Profile),
    leaderboard,
  });
  render(
    <ApiProvider api={fakeApi({ listMaps })}>
      <OnlineProvider api={server ? online : null}>
        <MemoryRouter initialEntries={[path]}>
          <LeaderboardsPage />
          <Address />
        </MemoryRouter>
      </OnlineProvider>
    </ApiProvider>,
  );
  return userEvent.setup();
}

const answering = (answer: Leaderboard = board([entry()])) =>
  vi.fn<OnlineApi['leaderboard']>().mockResolvedValue(answer);

const mapSelect = () => screen.findByRole('combobox', { name: 'Map' });
const group = (name: string) => within(screen.getByRole('group', { name }));
const pressed = (name: string) => group(name).getByRole('button', { pressed: true });
const table = () => screen.findByTestId('leaderboard');
const address = () => new URLSearchParams(screen.getByTestId('address').textContent ?? '');

describe('LeaderboardsPage', () => {
  it('says it needs the server when there is none', () => {
    renderPage({ server: false });

    expect(screen.getByRole('heading', { level: 1, name: 'Leaderboards' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });

  it('offers the online maps only, and starts on All Auckland, Moving, All time', async () => {
    const leaderboard = answering();
    renderPage({ leaderboard });

    await table();
    const select = await mapSelect();
    expect(within(select).getAllByRole('option')).toHaveLength(3);
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['All Auckland', 'Central Isthmus', 'West']);
    expect(select).toHaveValue('auckland');
    expect(
      group('Movement')
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Moving', 'No moving', 'Fixed view']);
    expect(pressed('Movement')).toHaveTextContent('Moving');
    expect(
      group('Period')
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['All time', 'This week', 'Today']);
    expect(pressed('Period')).toHaveTextContent('All time');
    expect(leaderboard).toHaveBeenCalledExactlyOnceWith('auckland', 'move', 'all');
  });

  it('starts on the first online map while All Auckland is not one', async () => {
    const leaderboard = answering();
    renderPage({ leaderboard, listMaps: () => Promise.resolve(mapsWithOnline('west', 'south')) });

    await table();
    expect(await mapSelect()).toHaveValue('west');
    expect(leaderboard).toHaveBeenCalledExactlyOnceWith('west', 'move', 'all');
  });

  it('keeps each choice in the address, and loads that board', async () => {
    const leaderboard = answering();
    const user = renderPage({ leaderboard });

    await user.selectOptions(await mapSelect(), 'central');
    expect(address().get('map')).toBe('central');
    expect(leaderboard).toHaveBeenLastCalledWith('central', 'move', 'all');

    await user.click(screen.getByRole('button', { name: 'No moving' }));
    expect(address().get('move')).toBe('nomove');
    expect(leaderboard).toHaveBeenLastCalledWith('central', 'nomove', 'all');

    await user.click(screen.getByRole('button', { name: 'This week' }));
    expect(address().get('period')).toBe('week');
    expect(address().get('map')).toBe('central');
    expect(address().get('move')).toBe('nomove');
    expect(leaderboard).toHaveBeenLastCalledWith('central', 'nomove', 'week');
  });

  it('takes its choices from the address', async () => {
    const leaderboard = answering();
    renderPage({ path: '/leaderboards?map=west&move=nmpz&period=day', leaderboard });

    await table();
    expect(await mapSelect()).toHaveValue('west');
    expect(pressed('Movement')).toHaveTextContent('Fixed view');
    expect(pressed('Period')).toHaveTextContent('Today');
    expect(leaderboard).toHaveBeenCalledExactlyOnceWith('west', 'nmpz', 'day');
  });

  // South is a map, but not one that is online.
  it.each(['map=south&move=fly&period=year', 'map=nowhere&move=&period='])(
    'falls back to the defaults for ?%s',
    async (search) => {
      const leaderboard = answering();
      renderPage({ path: `/leaderboards?${search}`, leaderboard });

      await table();
      expect(await mapSelect()).toHaveValue('auckland');
      expect(pressed('Movement')).toHaveTextContent('Moving');
      expect(pressed('Period')).toHaveTextContent('All time');
      expect(leaderboard).toHaveBeenCalledExactlyOnceWith('auckland', 'move', 'all');
    },
  );

  it('says the boards open later while no map is online, in place of the controls', async () => {
    const leaderboard = answering();
    renderPage({ leaderboard, listMaps: () => Promise.resolve(mapsWithOnline()) });

    expect(
      await screen.findByText('Leaderboards open once the first maps are ready.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(leaderboard).not.toHaveBeenCalled();
  });

  it('offers another go when the maps do not load', async () => {
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockRejectedValueOnce(new Error('no maps'))
      .mockResolvedValue(MAPS);
    const user = renderPage({ listMaps });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The maps didn’t load.');
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await table()).toHaveTextContent('Kākā');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lists each player by rank, with a link to their profile, level and score', async () => {
    renderPage({
      leaderboard: answering(
        board([
          entry(),
          entry({ rank: 2, playerId: 'p2', nickname: 'Ruru', level: 2, totalScore: 9050 }),
        ]),
      ),
    });

    const scores = await table();
    expect(scores.tagName).toBe('TABLE');
    expect(
      within(scores)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Rank', 'Player', 'Level', 'Score']);
    const [, first, second] = within(scores).getAllByRole('row');
    expect(
      within(first)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '4', '21,480']);
    expect(within(first).getByRole('rowheader')).toHaveTextContent('Kākā');
    expect(within(first).getByRole('link', { name: 'Kākā' })).toHaveAttribute(
      'href',
      '/profile/p1',
    );
    expect(
      within(second)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['2', '2', '9,050']);
    expect(within(second).getByRole('link', { name: 'Ruru' })).toHaveAttribute(
      'href',
      '/profile/p2',
    );
  });

  it('marks the caller’s own row', async () => {
    renderPage({
      leaderboard: answering(
        board([entry(), entry({ rank: 2, playerId: 'me', nickname: 'Tūī', isMe: true })], {
          rank: 2,
          totalScore: 21480,
        }),
      ),
    });

    const [, other, own] = within(await table()).getAllByRole('row');
    expect(own).toHaveAttribute('aria-current', 'true');
    expect(within(own).getByRole('rowheader')).toHaveTextContent(/^TūīYou$/);
    expect(other).not.toHaveAttribute('aria-current');
    expect(other).not.toHaveTextContent('You');
    // The row says it already.
    expect(screen.queryByText(/You’re #/)).not.toBeInTheDocument();
  });

  it('tells a caller ranked below the list where they stand', async () => {
    renderPage({ leaderboard: answering(board([entry()], { rank: 73, totalScore: 4493 })) });

    await table();
    expect(screen.getByText('You’re #73 with 4,493.')).toBeInTheDocument();
  });

  it('says nothing of a caller who is not ranked', async () => {
    renderPage();

    await table();
    expect(screen.queryByText(/You’re #/)).not.toBeInTheDocument();
  });

  it('says an empty board is there to be topped', async () => {
    renderPage({ leaderboard: answering(board()) });

    expect(await screen.findByText('No scores here yet. Be the first.')).toHaveAttribute(
      'role',
      'status',
    );
    expect(screen.queryByTestId('leaderboard')).not.toBeInTheDocument();
  });

  it('says it is loading until the scores arrive', async () => {
    renderPage({ leaderboard: () => new Promise(() => {}) });

    await mapSelect();
    expect(screen.getByRole('status')).toHaveTextContent('Loading scores…');
    expect(screen.queryByTestId('leaderboard')).not.toBeInTheDocument();
  });

  it('offers another go when the scores do not load', async () => {
    const leaderboard = vi
      .fn<OnlineApi['leaderboard']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(board([entry()]));
    const user = renderPage({ leaderboard });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The scores didn’t load.');
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await table()).toHaveTextContent('Kākā');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(leaderboard).toHaveBeenCalledTimes(2);
  });

  it('never shows the answer for a choice that has since changed', async () => {
    const allTime = deferred<Leaderboard>();
    const today = deferred<Leaderboard>();
    const leaderboard = vi.fn<OnlineApi['leaderboard']>((_map, _movement, period) =>
      period === 'all' ? allTime.promise : today.promise,
    );
    const user = renderPage({ leaderboard });
    await mapSelect();

    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(leaderboard).toHaveBeenCalledTimes(2);
    await act(() => today.resolve(boardOf('Today’s best')));
    await act(() => allTime.resolve(boardOf('Best ever')));

    expect(await table()).toHaveTextContent('Today’s best');
    expect(screen.queryByText('Best ever')).not.toBeInTheDocument();
  });

  it('keeps loading when only the older answer has arrived, even a failed one', async () => {
    const allTime = deferred<Leaderboard>();
    const today = deferred<Leaderboard>();
    const leaderboard = vi.fn<OnlineApi['leaderboard']>((_map, _movement, period) =>
      period === 'all' ? allTime.promise : today.promise,
    );
    const user = renderPage({ leaderboard });
    await mapSelect();

    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(leaderboard).toHaveBeenCalledTimes(2);
    await act(() => allTime.reject(new GameError('server_unavailable')));

    expect(screen.getByRole('status')).toHaveTextContent('Loading scores…');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks again for a choice that is returned to, without showing its old answer', async () => {
    const leaderboard = vi
      .fn<OnlineApi['leaderboard']>()
      .mockResolvedValueOnce(boardOf('Old news'))
      .mockReturnValue(new Promise(() => {}));
    const user = renderPage({ leaderboard });
    await table();

    await user.click(screen.getByRole('button', { name: 'Today' }));
    await user.click(screen.getByRole('button', { name: 'All time' }));

    expect(screen.getByRole('status')).toHaveTextContent('Loading scores…');
    expect(screen.queryByText('Old news')).not.toBeInTheDocument();
    expect(leaderboard).toHaveBeenCalledTimes(3);
  });
});
