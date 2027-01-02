import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, RankedBoard } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { fakeOnline } from '../../test/helpers';
import { SeasonBoard } from './SeasonBoard';
import { rankedEntry } from './testRanked';

const TOP = [
  rankedEntry(),
  rankedEntry({ rank: 2, playerId: 'p2', nickname: 'Tūī', rating: 1_016, division: 'silver', played: 3, won: 2, isMe: true }),
];
const boardWith = (overrides: Partial<RankedBoard> = {}): RankedBoard => ({
  season: '2027-01',
  entries: TOP,
  me: TOP[1],
  ...overrides,
});

function show(rankedBoard: OnlineApi['rankedBoard']) {
  render(
    <MemoryRouter>
      <SeasonBoard api={fakeOnline({ rankedBoard })} />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const rows = () => screen.getAllByRole('row').slice(1); // without the headers
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('SeasonBoard', () => {
  it('has the month’s name and every player’s rank, division, rating, played and won', async () => {
    show(async () => boardWith());

    await screen.findByRole('table');
    const board = within(screen.getByTestId('ranked-board'));
    expect(board.getByRole('heading', { level: 2, name: 'January 2027' })).toBeInTheDocument();
    expect(board.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Rank',
      'Player',
      'Rating',
      'Played',
      'Won',
    ]);
    expect(rows().map(cells)).toEqual([
      ['1', '1,320', '9', '7'],
      ['2', '1,016', '3', '2'],
    ]);
    expect(within(rows()[0]).getByRole('rowheader')).toHaveTextContent(/^KākāPlatinum$/);
    expect(board.getByRole('link', { name: 'Kākā' })).toHaveAttribute('href', '/profile/p1');
  });

  it('marks the player’s own row, and lists it once', async () => {
    show(async () => boardWith());

    await screen.findByRole('table');
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).not.toHaveAttribute('aria-current');
    expect(rows()[1]).toHaveAttribute('aria-current', 'true');
    expect(within(rows()[1]).getByText('You')).toBeInTheDocument();
  });

  it('adds the player’s own row below when they are not among the top', async () => {
    const me = rankedEntry({ rank: 63, playerId: 'p9', nickname: 'Tūī', rating: 940, isMe: true });
    show(async () => boardWith({ entries: [TOP[0]], me }));

    await screen.findByRole('table');
    expect(rows().map((row) => cells(row)[0])).toEqual(['1', '63']);
    expect(rows()[1]).toHaveAttribute('aria-current', 'true');
  });

  it('says so while nobody has played this month', async () => {
    show(async () => boardWith({ entries: [], me: null }));

    expect(
      await screen.findByText('Nobody has finished a ranked match this month. Be the first.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('can be asked for again when it did not load', async () => {
    const rankedBoard = vi
      .fn<OnlineApi['rankedBoard']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(boardWith());
    const user = show(rankedBoard);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the board…');

    expect(await screen.findByRole('alert')).toHaveTextContent('The board didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
