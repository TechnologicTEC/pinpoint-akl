import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { GameListItem, OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { fakeOnline } from '../../test/helpers';
import { GameList } from './GameList';

const game = (overrides: Partial<GameListItem>): GameListItem => ({
  gameId: 'g1',
  mapSlug: 'auckland',
  mapName: 'All Auckland',
  mode: 'classic',
  status: 'finished',
  totalScore: 18204,
  roundNo: 5,
  totalRounds: 5,
  createdAt: '2026-12-30T01:00:00Z',
  finishedAt: '2026-12-30T01:10:00Z',
  ...overrides,
});

function renderList(myGames: OnlineApi['myGames']) {
  return render(
    <MemoryRouter>
      <GameList api={fakeOnline({ myGames })} />
    </MemoryRouter>,
  );
}

const rows = async () => within(await screen.findByTestId('game-list')).getAllByRole('listitem');

describe('GameList', () => {
  it('asks for the last 20 games and says it is loading them', () => {
    const myGames = vi.fn<OnlineApi['myGames']>().mockReturnValue(new Promise(() => {}));
    renderList(myGames);

    expect(myGames).toHaveBeenCalledExactlyOnceWith(20);
    expect(screen.getByRole('status')).toHaveTextContent('Loading your games…');
  });

  it('carries on an active game, and opens a finished one as its summary', async () => {
    renderList(() =>
      Promise.resolve([
        game({
          gameId: 'live',
          status: 'active',
          roundNo: 2,
          totalScore: 4493,
          finishedAt: null,
        }),
        game({ gameId: 'done' }),
      ]),
    );
    const [active, finished] = await rows();

    expect(active).toHaveTextContent('Classic – All Auckland');
    expect(active).toHaveTextContent('30 Dec 2026 – Round 2 of 5 – 4,493 points so far');
    expect(within(active).getByRole('link', { name: 'Carry on' })).toHaveAttribute(
      'href',
      '/game/live',
    );
    expect(finished).toHaveTextContent('30 Dec 2026 – 18,204 points');
    expect(within(finished).getByRole('link', { name: 'Summary' })).toHaveAttribute(
      'href',
      '/game/done',
    );
    expect(within(finished).getByRole('link')).toHaveAccessibleDescription(
      'Classic – All Auckland',
    );
  });

  it.each([
    ['classic', 'Classic'],
    ['daily', 'Daily'],
    ['challenge', 'Challenge'],
    ['streak', 'Suburb Streak'],
  ] as const)('names a %s game "%s"', async (mode, name) => {
    renderList(() => Promise.resolve([game({ mode })]));
    const [row] = await rows();
    expect(row).toHaveTextContent(`${name} – All Auckland`);
  });

  // A streak has no points and no last round: how far it got is the suburb it is on.
  it.each([
    ['active', 'Suburb 4'],
    ['finished', 'Ended at suburb 4'],
  ] as const)('says how far an %s streak got', async (status, text) => {
    renderList(() =>
      Promise.resolve([
        game({ mode: 'streak', status, roundNo: 4, totalRounds: 0, totalScore: 0 }),
      ]),
    );
    const [row] = await rows();

    expect(row).toHaveTextContent(text);
    expect(row).not.toHaveTextContent(/points|of 0/);
  });

  it('points a new player to a game', async () => {
    renderList(() => Promise.resolve([]));

    expect(await screen.findByText(/No games yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Play a game' })).toHaveAttribute('href', '/play');
    expect(screen.queryByTestId('game-list')).not.toBeInTheDocument();
  });

  it('offers another go when the games do not load', async () => {
    const user = userEvent.setup();
    const myGames = vi
      .fn<OnlineApi['myGames']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue([game({})]);
    renderList(myGames);

    expect(await screen.findByRole('alert')).toHaveTextContent('Your games didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await rows()).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
