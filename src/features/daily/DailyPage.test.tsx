import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { ChallengeInfo, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameApi } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { DailyPage } from './DailyPage';

const daily: ChallengeInfo = {
  slug: 'dayy2345',
  map: TEST_MAPS[0],
  settings: { movement: 'move', timeLimitS: 180, rounds: 5 },
  dailyDate: '2027-01-02',
  creatorNickname: null,
  isCreator: false,
  players: 12,
  myGame: null,
};
const active: ChallengeInfo = {
  ...daily,
  myGame: { gameId: 'g-1', status: 'active', totalScore: 4000 },
};
const finished: ChallengeInfo = {
  ...daily,
  myGame: { gameId: 'g-1', status: 'finished', totalScore: 12_345 },
};

const results = {
  challenge: finished,
  entries: [
    {
      rank: 1,
      playerId: 'me',
      nickname: 'Tūī',
      totalScore: 12_345,
      roundScores: [5000, 4000, 3000, 345, 0],
      finishedAt: '2027-01-01T20:00:00Z',
      isMe: true,
    },
  ],
};

const player = (dailyStreak: number) => ({ nickname: 'Tūī', dailyStreak }) as Profile;

function renderDaily(overrides: Partial<OnlineApi> | null = {}) {
  const online =
    overrides &&
    fakeOnline({
      getProfile: () => Promise.resolve(player(3)),
      getDaily: vi.fn<OnlineApi['getDaily']>().mockResolvedValue(daily),
      challengeResults: vi.fn<OnlineApi['challengeResults']>().mockResolvedValue(results),
      ...overrides,
    });
  const api = fakeApi({
    startGame: vi.fn<GameApi['startGame']>().mockResolvedValue({
      gameId: 'g-1',
      map: daily.map,
      settings: daily.settings,
    }),
  });
  const router = createMemoryRouter(
    [
      { path: '/daily', element: <DailyPage /> },
      { path: '/game/:gameId', element: <h1>Game screen</h1> },
    ],
    { initialEntries: ['/daily'] },
  );
  render(
    <ApiProvider api={api}>
      <OnlineProvider api={online}>
        <RouterProvider router={router} />
      </OnlineProvider>
    </ApiProvider>,
  );
  return { api, online, router, user: userEvent.setup() };
}

describe('DailyPage', () => {
  it('shows today’s Auckland date, the map and settings, and the daily streak', async () => {
    renderDaily();

    expect(await screen.findByRole('heading', { name: 'Saturday 2 January' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Daily challenge' })).toBeInTheDocument();
    expect(screen.getByText('Your daily streak: 3 days')).toBeInTheDocument();
    const values = screen.getAllByRole('definition').map((value) => value.textContent);
    expect(values).toEqual(['All Auckland', 'Moving', '3 min', '5']);
  });

  it('fetches the streak afresh, for a daily finished since the site was opened', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(player(0))
      .mockResolvedValue(player(1));
    renderDaily({ getProfile });

    expect(await screen.findByText('Your daily streak: 1 day')).toBeInTheDocument();
  });

  it('starts today’s daily from its button', async () => {
    const { api, online, router, user } = renderDaily();

    const play = await screen.findByTestId('daily-play');
    expect(play).toHaveAccessibleName('Play today’s daily');
    expect(screen.queryByTestId('results-board')).not.toBeInTheDocument();
    expect(online!.challengeResults).not.toHaveBeenCalled();

    await user.click(play);

    expect(api.startGame).toHaveBeenCalledWith('auckland', daily.settings, 'dayy2345');
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-1'));
  });

  it('offers to carry on with a daily that is under way', async () => {
    renderDaily({ getDaily: async () => active });

    expect(await screen.findByTestId('daily-play')).toHaveAccessibleName('Carry on');
    expect(screen.queryByTestId('results-board')).not.toBeInTheDocument();
  });

  it('shows the score and the results board once it is finished', async () => {
    const { online } = renderDaily({ getDaily: async () => finished });

    expect(await screen.findByText('You scored 12,345 out of 25,000.')).toBeInTheDocument();
    expect(await screen.findByTestId('results-board')).toBeInTheDocument();
    expect(online!.challengeResults).toHaveBeenCalledWith('dayy2345');
    expect(screen.queryByTestId('daily-play')).not.toBeInTheDocument();
  });

  it('asks again each time the page is opened, so a finished daily offers no Play', async () => {
    const getDaily = vi
      .fn<OnlineApi['getDaily']>()
      .mockResolvedValueOnce(daily)
      .mockResolvedValue(finished);
    const { router, user } = renderDaily({ getDaily });
    await user.click(await screen.findByTestId('daily-play'));
    await screen.findByRole('heading', { name: 'Game screen' });

    await act(() => router.navigate('/daily'));

    expect(await screen.findByText('You scored 12,345 out of 25,000.')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-play')).not.toBeInTheDocument();
  });

  it('says it is loading until the daily arrives', async () => {
    renderDaily({ getDaily: () => new Promise(() => {}) });

    expect(await screen.findByText('Loading today’s daily…')).toHaveAttribute('role', 'status');
  });

  it('says when the daily doesn’t load, and loads it on a retry', async () => {
    const getDaily = vi
      .fn<OnlineApi['getDaily']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(daily);
    const { user } = renderDaily({ getDaily });

    expect(await screen.findByRole('alert')).toHaveTextContent('The daily didn’t load.');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('daily-play')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when it opens, not that it failed, while All Auckland has too few locations', async () => {
    renderDaily({ getDaily: () => Promise.reject(new GameError('no_locations')) });

    expect(
      await screen.findByText(/The daily opens once the All Auckland map is ready/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Play a solo game' })).toHaveAttribute('href', '/play');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('needs the server', () => {
    renderDaily(null);

    expect(screen.getByRole('heading', { level: 1, name: 'Daily challenge' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });
});
