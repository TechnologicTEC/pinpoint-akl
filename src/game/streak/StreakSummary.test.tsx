import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile, StreakResult } from '../../lib/onlineTypes';
import { GameError, type GameHandle, type GameSummary } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { fakeOnline, TEST_MAPS } from '../../test/helpers';
import type { StreakState } from './streakMachine';
import { StreakSummary } from './StreakSummary';

type Ending = Extract<StreakState, { phase: 'ending' }>;

const game: GameHandle = {
  gameId: 'g-1',
  map: TEST_MAPS[1],
  settings: { movement: 'move', timeLimitS: null, rounds: 0 },
  mode: 'streak',
};
const wrong: StreakResult = {
  roundNo: 4,
  correct: false,
  actual: { lat: -36.85, lng: 174.74 },
  guess: { lat: -36.86, lng: 174.78 },
  actualSuburb: { id: 'ponsonby', name: 'Ponsonby', paths: [] },
  guessSuburb: null,
  streak: 3,
  finished: true,
  bestStreak: 7,
};
const summary: GameSummary = {
  ...game,
  totalScore: 0,
  rounds: [],
  finishedAt: '2027-01-01T00:05:00.000Z',
  xpGained: 75,
  newBadges: [{ slug: 'first_game', name: 'First game', description: 'Finish a game.' }],
  streak: 3,
};
const live: Ending = {
  phase: 'ending',
  game,
  result: wrong,
  previousBest: 7,
  streak: 3,
  summary,
  summaryFailed: false,
};
const reopened: Ending = { ...live, result: null, previousBest: null };

async function renderSummary(
  ending: Ending,
  { bestStreak = 0, ...overrides }: Partial<OnlineApi> & { bestStreak?: number } = {},
) {
  const online = fakeOnline({
    getProfile: async () => ({ nickname: 'Tūī', bestStreak }) as Profile,
    ...overrides,
  });
  const router = createMemoryRouter(
    [
      { path: '/game/g-1', element: <StreakSummary ending={ending} playAgainRef={createRef()} /> },
      { path: '/game/:gameId', element: <h1>Next game</h1> },
      { path: '/streak', element: <h1>Suburb Streak</h1> },
    ],
    { initialEntries: ['/game/g-1'] },
  );
  render(
    <OnlineProvider api={online}>
      <RouterProvider router={router} />
    </OnlineProvider>,
  );
  await act(async () => {}); // the profile
  return router;
}

const panel = () => screen.getByTestId('streak-summary');

describe('StreakSummary', () => {
  it('shows the verdict, the final streak, the XP and each new badge', async () => {
    await renderSummary(live);

    expect(screen.getByTestId('streak-result')).toHaveTextContent('No. That was Ponsonby.');
    expect(screen.getByRole('heading', { level: 2, name: 'Streak over' })).toBeInTheDocument();
    expect(screen.getByTestId('streak-final')).toHaveTextContent('Final streak: 3');
    expect(panel()).toHaveTextContent('+75 XP');
    expect(screen.getByRole('list', { name: 'New badges' })).toHaveTextContent('First game');
    expect(screen.getByRole('link', { name: 'Change map' })).toHaveAttribute('href', '/streak');
  });

  it('shows the same ending for a game finished earlier, without the verdict', async () => {
    await renderSummary(reopened, { bestStreak: 7 });

    expect(screen.queryByTestId('streak-result')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Streak over' })).toBeInTheDocument();
    expect(screen.getByTestId('streak-final')).toHaveTextContent('Final streak: 3');
    expect(screen.getByTestId('streak-best')).toHaveTextContent('Your best streak is 7.');
    expect(panel()).toHaveTextContent('+75 XP');
    expect(screen.getByTestId('streak-again')).toBeInTheDocument();
  });

  it.each([
    ['beats the best before it', 2, 3, 'That’s a new best streak.'],
    ['ties with the best before it', 3, 3, 'Your best streak is 3.'],
    ['falls short of it', 7, 7, 'Your best streak is 7.'],
  ])('says whether the streak is a new best when it %s', async (_case, previousBest, best, text) => {
    await renderSummary({ ...live, previousBest, result: { ...wrong, bestStreak: best } });
    expect(screen.getByTestId('streak-best')).toHaveTextContent(text);
  });

  it.each([
    ['the profile', 3],
    ['a profile fetched before the game ended', 2],
  ])('says when a game finished earlier is the best, going by %s', async (_source, bestStreak) => {
    await renderSummary(reopened, { bestStreak });
    expect(screen.getByTestId('streak-best')).toHaveTextContent('That’s your best streak so far.');
  });

  it('does not call a streak of none the best', async () => {
    await renderSummary({
      ...live,
      streak: 0,
      previousBest: 0,
      result: { ...wrong, streak: 0, bestStreak: 0 },
    });
    expect(screen.getByTestId('streak-best')).toHaveTextContent('Your best streak is 0.');
  });

  it.each([
    ['just ended', live],
    ['finished earlier', reopened],
  ])('says that a community map does not count, for a game %s', async (_when, ending) => {
    const map = { ...game.map, slug: 'u-abcd2345', kind: 'community' } as const;
    await renderSummary({ ...ending, game: { ...game, map } }, { bestStreak: 7 });

    expect(screen.getByTestId('streak-best')).toHaveTextContent(
      /^Streaks on community maps don’t count towards your best\.$/,
    );
  });

  it('Change map goes back to the picker with the same map chosen', async () => {
    const router = await renderSummary(live);
    fireEvent.click(screen.getByRole('link', { name: 'Change map' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/streak'));
    expect(router.state.location.state).toEqual({ mapSlug: 'city-centre' });
  });

  it('shows the streak while the XP is still on its way', async () => {
    await renderSummary({ ...live, summary: null });

    expect(screen.getByTestId('streak-final')).toHaveTextContent('Final streak: 3');
    expect(panel()).toHaveTextContent('Adding up your XP…');
    expect(screen.queryByRole('list', { name: 'New badges' })).not.toBeInTheDocument();
  });

  it('says when the XP does not load', async () => {
    await renderSummary({ ...live, summary: null, summaryFailed: true });

    expect(screen.getByRole('alert')).toHaveTextContent('Your XP and badges didn’t load.');
    expect(panel()).not.toHaveTextContent('Adding up');
  });

  it('plays again on the same map', async () => {
    const startStreak = vi
      .fn<OnlineApi['startStreak']>()
      .mockResolvedValue({ ...game, gameId: 'g-2' });
    const router = await renderSummary(live, { startStreak });
    const again = screen.getByTestId('streak-again');
    expect(again).toHaveAccessibleName('Play again');

    fireEvent.click(again, { detail: 2 }); // the second click on the guess button
    expect(startStreak).not.toHaveBeenCalled();
    fireEvent.click(again);
    fireEvent.click(again);

    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-2'));
    expect(startStreak).toHaveBeenCalledExactlyOnceWith('city-centre');
  });

  it('says when the next game does not start, and lets the player try again', async () => {
    const startStreak = vi
      .fn<OnlineApi['startStreak']>()
      .mockRejectedValue(new GameError('server_unavailable'));
    await renderSummary(live, { startStreak });

    fireEvent.click(screen.getByTestId('streak-again'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The streak didn’t start.');

    fireEvent.click(screen.getByTestId('streak-again'));
    await waitFor(() => expect(startStreak).toHaveBeenCalledTimes(2));
  });
});
