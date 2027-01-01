import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { ChallengeResults, OnlineApi } from '../../lib/onlineTypes';
import { DEFAULT_SETTINGS, GameError } from '../../lib/types';
import { fakeOnline, TEST_MAPS } from '../../test/helpers';
import { ResultsBoard } from './ResultsBoard';

const entry = (rank: number, nickname: string, roundScores: number[], isMe = false) => ({
  rank,
  playerId: `player-${rank}`,
  nickname,
  totalScore: roundScores.reduce((sum, score) => sum + score, 0),
  roundScores,
  finishedAt: '2027-01-01T20:00:00Z',
  isMe,
});

const results: ChallengeResults = {
  challenge: {
    slug: 'abcd2345',
    map: TEST_MAPS[0],
    settings: DEFAULT_SETTINGS,
    dailyDate: null,
    creatorNickname: 'Tūī',
    isCreator: false,
    players: 2,
    myGame: { gameId: 'g-1', status: 'finished', totalScore: 12_000 },
  },
  entries: [
    entry(1, 'Kererū', [5000, 4000, 3000, 2000, 1000]),
    entry(2, 'Pīwakawaka', [4000, 3000, 2500, 2000, 500], true),
  ],
};

function renderBoard(challengeResults: OnlineApi['challengeResults']) {
  render(
    <MemoryRouter>
      <ResultsBoard api={fakeOnline({ challengeResults })} slug="abcd2345" />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const phoneRounds = (row: HTMLElement) => within(row).getByTestId('phone-rounds');

/** What is in each cell, without the line that only a phone shows. */
function cells(row: HTMLElement) {
  const wide = row.cloneNode(true) as HTMLElement;
  phoneRounds(wide).remove();
  return [...wide.querySelectorAll('th, td')].map((cell) => cell.textContent);
}

describe('ResultsBoard', () => {
  it('tables each player by rank, with a link to them, every round and the total', async () => {
    const challengeResults = vi.fn<OnlineApi['challengeResults']>().mockResolvedValue(results);
    renderBoard(challengeResults);

    const board = within(await screen.findByTestId('results-board'));
    expect(challengeResults).toHaveBeenCalledWith('abcd2345');
    expect(board.getByRole('table', { name: 'Results' })).toBeInTheDocument();
    const names = ['Rank', 'Player', ...[1, 2, 3, 4, 5].map((n) => `Round ${n}`), 'Total'];
    const headers = board.getAllByRole('columnheader');
    expect(headers).toHaveLength(names.length);
    headers.forEach((header, index) => expect(header).toHaveAccessibleName(names[index]));

    const [, first, second] = board.getAllByRole('row');
    expect(cells(first)).toEqual([
      '1',
      'Kererū',
      '5,000',
      '4,000',
      '3,000',
      '2,000',
      '1,000',
      '15,000',
    ]);
    expect(cells(second)[7]).toBe('12,000');
    expect(within(first).getByRole('rowheader')).toHaveTextContent('Kererū');
    expect(board.getByRole('link', { name: 'Kererū' })).toHaveAttribute(
      'href',
      '/profile/player-1',
    );
  });

  // jsdom applies no stylesheet, so a narrow screen is stood for by the classes that hide things.
  it('puts the rounds on a line under the player on a phone, in place of their columns', async () => {
    renderBoard(async () => results);

    const board = within(await screen.findByTestId('results-board'));
    const [header, first] = board.getAllByRole('row');
    expect(phoneRounds(first)).toHaveTextContent(/^Rounds: 5,000 4,000 3,000 2,000 1,000$/);
    expect(phoneRounds(first)).toHaveClass('sm:hidden');
    for (const row of [header, first]) {
      const hidden = [...row.children].map((cell) => cell.classList.contains('max-sm:hidden'));
      expect(hidden).toEqual([false, false, true, true, true, true, true, false]);
    }
  });

  it('marks the row of the player looking at it', async () => {
    renderBoard(async () => results);

    const board = within(await screen.findByTestId('results-board'));
    const [, first, second] = board.getAllByRole('row');
    expect(second).toHaveTextContent('Pīwakawaka (you)');
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(first).not.toHaveTextContent('(you)');
    expect(first).not.toHaveAttribute('aria-current');
  });

  it('says so when no one has finished', async () => {
    renderBoard(async () => ({ ...results, entries: [] }));

    const board = await screen.findByTestId('results-board');
    expect(board).toHaveTextContent('No one has finished it yet.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says it is loading until the server answers', () => {
    renderBoard(() => new Promise(() => {}));

    expect(screen.getByRole('status')).toHaveTextContent('Loading results…');
  });

  it('shows nothing when the player may not see the results', async () => {
    const challengeResults = vi
      .fn<OnlineApi['challengeResults']>()
      .mockRejectedValue(new GameError('not_allowed'));
    renderBoard(challengeResults);

    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('results-board')).not.toBeInTheDocument();
  });

  it('says when the results don’t load, and loads them on a retry', async () => {
    const challengeResults = vi
      .fn<OnlineApi['challengeResults']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(results);
    const user = renderBoard(challengeResults);

    expect(await screen.findByRole('alert')).toHaveTextContent('The results didn’t load.');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
