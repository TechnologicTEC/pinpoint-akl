import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import { DEFAULT_SETTINGS, type GameApi, type GameHandle } from '../../lib/types';
import { deferred, fakeApi, TEST_MAPS } from '../../test/helpers';
import HomePage from './HomePage';

const started: GameHandle = { gameId: 'g-42', map: TEST_MAPS[0], settings: DEFAULT_SETTINGS };

function renderHome(startGame: GameApi['startGame']) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <HomePage /> },
      { path: '/play', element: <h1>Play picker</h1> },
      { path: '/game/:gameId', element: <h1>Game screen</h1> },
    ],
    { initialEntries: ['/'] },
  );
  render(
    <ApiProvider api={fakeApi({ startGame })}>
      <RouterProvider router={router} />
    </ApiProvider>,
  );
  return { router, user: userEvent.setup() };
}

describe('HomePage', () => {
  it('names the game, pitches it and explains it in three steps', () => {
    renderHome(vi.fn<GameApi['startGame']>());

    expect(screen.getByRole('heading', { level: 1, name: 'Pinpoint AKL' })).toBeInTheDocument();
    expect(screen.getByText(/somewhere in Tāmaki Makaurau Auckland/)).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'How it works' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
  });

  it('starts a default game on the whole-Auckland map and opens it', async () => {
    const startGame = vi.fn<GameApi['startGame']>().mockResolvedValue(started);
    const { router, user } = renderHome(startGame);

    await user.click(screen.getByTestId('play-now'));

    expect(startGame).toHaveBeenCalledTimes(1);
    expect(startGame).toHaveBeenCalledWith('auckland', DEFAULT_SETTINGS, undefined);
    expect(await screen.findByRole('heading', { name: 'Game screen' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/game/g-42');
  });

  it('shows a busy button while the game is being created and ignores a second press', async () => {
    const pending = deferred<GameHandle>();
    const startGame = vi.fn<GameApi['startGame']>().mockReturnValue(pending.promise);
    const { router, user } = renderHome(startGame);
    const playNow = screen.getByTestId('play-now');
    expect(playNow).not.toHaveAttribute('aria-busy', 'true');

    await user.click(playNow);
    expect(playNow).toHaveAttribute('aria-busy', 'true');
    expect(playNow).toHaveTextContent('Starting');
    await user.click(playNow);
    expect(startGame).toHaveBeenCalledTimes(1);

    pending.resolve(started);
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-42'));
  });

  it('shows an alert when the game cannot be created and lets the player try again', async () => {
    const startGame = vi
      .fn<GameApi['startGame']>()
      .mockRejectedValueOnce(new Error('storage is full'))
      .mockResolvedValue(started);
    const { router, user } = renderHome(startGame);
    const playNow = screen.getByTestId('play-now');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(playNow);
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t start/i);
    expect(playNow).not.toHaveAttribute('aria-busy', 'true');
    expect(playNow).toBeEnabled();
    expect(router.state.location.pathname).toBe('/');

    await user.click(playNow);
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-42'));
    expect(startGame).toHaveBeenCalledTimes(2);
  });

  it('links to the play picker', async () => {
    const { router, user } = renderHome(vi.fn<GameApi['startGame']>());

    await user.click(screen.getByRole('link', { name: 'Choose a map and settings' }));

    expect(await screen.findByRole('heading', { name: 'Play picker' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/play');
  });

  it('reaches both actions with Tab and presses play-now with Enter or Space', async () => {
    const startGame = vi.fn<GameApi['startGame']>().mockRejectedValue(new Error('offline'));
    const { user } = renderHome(startGame);
    const playNow = screen.getByTestId('play-now');

    await user.tab();
    expect(playNow).toHaveFocus();
    await user.keyboard('{Enter}');
    await screen.findByRole('alert');
    expect(startGame).toHaveBeenCalledTimes(1);

    expect(playNow).toHaveFocus();
    await user.keyboard(' ');
    await waitFor(() => expect(startGame).toHaveBeenCalledTimes(2));

    await user.tab();
    expect(screen.getByRole('link', { name: 'Choose a map and settings' })).toHaveFocus();
  });
});
