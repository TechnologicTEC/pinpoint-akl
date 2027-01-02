import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { guessOf, matchState, player, resultsState, roundResult } from '../match/testMatch';
import { StandingRoundNote, StandingStatus } from './StandingPanel';

const PLAYERS = [player(1), player(2), player(3, { eliminatedRound: 1 }), player(4)];
const standing = (players = PLAYERS) =>
  matchState({ mode: 'last_standing', totalRounds: null, roundNo: 2, players });

const out = (...numbers: number[]) =>
  resultsState({
    mode: 'last_standing',
    totalRounds: null,
    result: roundResult({
      guesses: [1, 2, 3, 4].map((n) => ({
        ...guessOf(n, 1_000, 500),
        eliminated: numbers.includes(n),
      })),
    }),
  });

describe('StandingStatus', () => {
  it('says how many players are left', () => {
    render(<StandingStatus match={standing()} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^3 players left$/);
  });

  it('leaves it to the screen to tell an eliminated player that they are watching', () => {
    render(<StandingStatus match={standing()} me="p3" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^3 players left$/);
  });

  it('does not count one who has left', () => {
    const players = [...PLAYERS.slice(0, 3), player(4, { left: true })];
    render(<StandingStatus match={standing(players)} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent('2 players left');
  });
});

describe('StandingRoundNote', () => {
  it('says who is out', () => {
    render(<StandingRoundNote match={out(2)} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^Kererū is out\.$/);
  });

  it('names both when there are two', () => {
    render(<StandingRoundNote match={out(2, 4)} me="p1" />);

    expect(screen.getByText('Kererū is out.')).toBeInTheDocument();
    expect(screen.getByText('Weka is out.')).toBeInTheDocument();
  });

  it('says nothing when nobody is', () => {
    const { container } = render(<StandingRoundNote match={out()} me="p1" />);

    expect(container).toBeEmptyDOMElement();
  });
});
