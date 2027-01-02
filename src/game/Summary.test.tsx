import { cleanup, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../api/context';
import type { GameSummary } from '../lib/types';
import { fakeApi, TEST_MAPS } from '../test/helpers';
import { Summary } from './Summary';

const place = { lat: -36.85, lng: 174.74 };
const summary: GameSummary = {
  gameId: 'g-1',
  map: TEST_MAPS[0],
  settings: { movement: 'move', timeLimitS: null, rounds: 5 },
  totalScore: 20_000,
  rounds: [1, 2, 3, 4, 5].map((roundNo) => ({
    roundNo,
    actual: place,
    guess: place,
    distanceM: 400,
    score: 4_000,
    totalScore: 4_000 * roundNo,
    finished: roundNo === 5,
  })),
  finishedAt: '2027-01-01T00:05:00.000Z',
  xpGained: 200,
  newBadges: [
    { slug: 'first_game', name: 'First game', description: 'Finish a game.' },
    { slug: 'big_game', name: 'Big game', description: 'Score 20,000 in one game.' },
  ],
  medals: [
    { suburbName: 'Ponsonby', medal: 'gold' },
    { suburbName: 'Epsom', medal: 'bronze' },
  ],
};

function renderSummary(extra: Partial<GameSummary> = {}, browserOnly = false) {
  render(
    <ApiProvider api={fakeApi()}>
      <MemoryRouter>
        <Summary
          summary={{ ...summary, ...extra }}
          browserOnly={browserOnly}
          playAgainRef={createRef()}
        />
      </MemoryRouter>
    </ApiProvider>,
  );
}

const footer = () => screen.getByTestId('roadside-footer');

describe('Summary', () => {
  it('badges and medals are outside the sticky footer; the footer holds the total, the XP and the buttons', () => {
    renderSummary();

    for (const id of ['summary-total', 'summary-xp', 'play-again', 'change-map']) {
      expect(footer()).toContainElement(screen.getByTestId(id));
    }
    expect(footer()).not.toContainElement(screen.getByRole('list', { name: 'New badges' }));
    expect(footer()).not.toContainElement(screen.getByTestId('summary-medals'));
    expect(screen.getAllByTestId('summary-badge')).toHaveLength(2);
  });

  it('the note about a game kept in the browser is outside it too', () => {
    renderSummary({ xpGained: undefined, newBadges: undefined, medals: undefined }, true);
    expect(footer()).not.toContainElement(screen.getByTestId('summary-local'));
  });

  it('says what a community map leaves out, and nothing of it on an official one', () => {
    const map = { ...summary.map, slug: 'u-abcd2345', kind: 'community' } as const;
    renderSummary({ map, medals: [] });
    expect(screen.getByTestId('summary-community')).toHaveTextContent(
      'Games on community maps earn XP, but no medals, score badges or leaderboard place.',
    );
    expect(footer()).not.toContainElement(screen.getByTestId('summary-community'));

    cleanup();
    renderSummary();
    expect(screen.queryByTestId('summary-community')).not.toBeInTheDocument();
  });

  it('names the medals of the game in round order and links to the map of them', () => {
    renderSummary();
    const line = screen.getByTestId('summary-medals');
    expect(line).toHaveTextContent('Medals this game: gold in Ponsonby, bronze in Epsom');
    expect(within(line).getByRole('link')).toHaveAttribute('href', '/explore');
  });

  it.each([undefined, []])(
    'a summary without medals (an older server, a browser game) has no medal line: %j',
    (medals) => {
      renderSummary({ medals });
      expect(screen.queryByTestId('summary-medals')).not.toBeInTheDocument();
      expect(screen.queryByText(/Medals this game/)).not.toBeInTheDocument();
    },
  );
});
