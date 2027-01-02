import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { PartyProvider } from '../../party/context';
import { fakeOnline, fakeParty } from '../../test/helpers';
import { RankedPage } from './RankedPage';
import { matched, rankedEntry, rankedStatus, waiting } from './testRanked';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

function renderPage(overrides: Partial<OnlineApi> = {}, server = true) {
  const api = fakeOnline({
    getProfile: async () => ({ nickname: 'Tūī', rating: 1_016 }) as Profile,
    rankedStatus: async () => rankedStatus(),
    rankedEnqueue: async () => waiting(5, 140),
    rankedCancel: async () => rankedStatus(),
    rankedBoard: async () => ({ season: '2027-01', entries: [rankedEntry()], me: null }),
    ...overrides,
  });
  const router = createMemoryRouter(
    [
      { path: '/ranked', element: <RankedPage /> },
      { path: '/party/:code', element: <h1>The match</h1> },
    ],
    { initialEntries: ['/ranked'] },
  );
  render(
    <OnlineProvider api={server ? api : null}>
      <PartyProvider api={server ? fakeParty() : null}>
        <RouterProvider router={router} />
      </PartyProvider>
    </OnlineProvider>,
  );
  return { router, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) };
}

const find = () => screen.findByTestId('ranked-find');

describe('RankedPage', () => {
  it('needs the server, and says how ranked duels go all the same', () => {
    renderPage({}, false);

    expect(screen.getByRole('heading', { level: 1, name: 'Ranked duels' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
    expect(screen.getByText(/Leaving a match counts as a loss\.$/)).toBeInTheDocument();
    expect(
      screen.getByText(/Street View isn’t available for you.*first two times in 24 hours.*After that.*a loss/),
    ).toBeInTheDocument();
  });

  it('has the rating, the division, how far the next one is and the board', async () => {
    renderPage();

    expect(await screen.findByTestId('ranked-rating')).toHaveTextContent(/^1,016$/);
    // ARIA gives a paragraph no name, so the label is only the words before the number.
    expect(screen.getByTestId('ranked-rating')).not.toHaveAttribute('aria-labelledby');
    expect(screen.getByText('Silver')).toBeInTheDocument();
    expect(screen.getByText('84 points to Gold')).toBeInTheDocument();
    expect(await find()).toHaveTextContent('Find a match');
    expect(await screen.findByTestId('ranked-board')).toBeInTheDocument();
  });

  it.each([
    [1_099, 'silver', '1 point to Gold'],
    [1_540, 'diamond', 'The top division'],
  ] as const)('says at %i what is next', async (rating, division, words) => {
    renderPage({ rankedStatus: async () => rankedStatus({ rating, division }) });
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('while waiting has the seconds waited, the gap and the way out', async () => {
    const { user } = renderPage();
    await user.click(await find());

    const status = screen.getByRole('status', { name: 'Queue' });
    expect(status).toHaveTextContent('Looking for an opponent…');
    expect(await screen.findByText('5 seconds so far')).toBeInTheDocument();
    expect(screen.getByText('Within 140 points')).toBeInTheDocument();
    expect(screen.getByText(/Keep this tab open/)).toBeInTheDocument();
    // Two who have met that often wait for ever if nobody else comes.
    expect(screen.getByText(/the same player at most five times in 24 hours/)).toBeInTheDocument();
    expect(screen.queryByTestId('ranked-find')).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.getByText('6 seconds so far')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stop looking' }));
    expect(await find()).toBeInTheDocument();
    expect(status).toHaveTextContent('');
  });

  it('says Anyone once any gap will do', async () => {
    const { user } = renderPage({ rankedEnqueue: async () => waiting(61, null) });
    await user.click(await find());
    expect(await screen.findByText('Anyone')).toBeInTheDocument();
  });

  it('reads out that it is looking in a region that was there before', async () => {
    const { user } = renderPage();
    const button = await find();
    const status = screen.getByRole('status', { name: 'Queue' });
    expect(status).toHaveTextContent('');
    await user.click(button);
    expect(screen.getByRole('status', { name: 'Queue' })).toBe(status);
    // What changes every second or so is outside it.
    expect(status).not.toHaveTextContent(/seconds|points/);
  });

  it('keeps the focus on the page when the button pressed goes', async () => {
    const { user } = renderPage();
    (await find()).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

    (await screen.findByTestId('ranked-cancel')).focus();
    await user.keyboard('{Enter}');
    await find();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('opens the match when there is one', async () => {
    const { router, user } = renderPage({ rankedEnqueue: async () => matched() });
    await user.click(await find());
    await waitFor(() => expect(router.state.location.pathname).toBe('/party/ABC234'));
  });

  it('offers the way back to a match that was left by a reload', async () => {
    const { user } = renderPage({ rankedStatus: async () => matched() });

    const back = await screen.findByRole('link', { name: 'Back to your match' });
    expect(screen.queryByTestId('ranked-find')).not.toBeInTheDocument();
    expect(screen.getByTestId('ranked-rating')).toBeInTheDocument();
    await user.click(back);
    expect(await screen.findByText('The match')).toBeInTheDocument();
  });

  it.each([
    ['match_running', 'You’re in a party’s match. Finish it or leave it first.'],
    ['no_locations', 'Ranked duels aren’t ready yet. Check back soon.'],
    ['server_unavailable', 'The game server can’t be reached. Check your connection.'],
  ] as const)('says why it could not join the queue: %s', async (code, words) => {
    const { user } = renderPage({ rankedEnqueue: () => Promise.reject(new GameError(code)) });
    await user.click(await find());
    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(screen.getByTestId('ranked-find')).toBeInTheDocument();
  });

  it('says once that the rating did not load, and tries again', async () => {
    const status = vi
      .fn<OnlineApi['rankedStatus']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(rankedStatus());
    const { user } = renderPage({ rankedStatus: status });

    expect(await screen.findByRole('alert')).toHaveTextContent('Your rating didn’t load.');
    expect(screen.queryByTestId('ranked-board')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('ranked-rating')).toBeInTheDocument();
  });
});
