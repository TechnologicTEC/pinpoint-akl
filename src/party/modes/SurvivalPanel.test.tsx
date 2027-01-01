import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RoundGuess } from '../../lib/partyTypes';
import { guessOf, matchState, player, resultsState, roundResult } from '../match/testMatch';
import { SurvivalRoundNote, SurvivalStatus } from './SurvivalPanel';

const SUBURB = { id: 's1', name: 'Ponsonby', paths: [] };

const pin = (
  n: number,
  correct: boolean,
  lifeLost: boolean,
  distanceM: number | null,
): RoundGuess => ({ ...guessOf(n, 100, distanceM), correct, lifeLost });

const survival = (roundNo: number, guesses: RoundGuess[]) =>
  resultsState({
    mode: 'survival',
    totalRounds: null,
    roundNo,
    result: roundResult({ roundNo, actualSuburb: SUBURB, guesses }),
  });

const marks = () => screen.getAllByTestId('suburb-mark');

describe('SurvivalStatus', () => {
  it('shows each player’s lives as three marks, and says how many', () => {
    const players = [
      player(1, { lives: 2 }),
      player(2, { lives: 3 }),
      player(3, { lives: 1 }),
      player(4, { lives: 0, eliminatedRound: 3 }),
    ];
    render(<SurvivalStatus match={matchState({ mode: 'survival', players })} me="p1" />);

    const lives = screen.getAllByTestId('lives');
    lives.forEach((shown, index) => {
      expect(shown).toHaveAccessibleName(['2 lives', '3 lives', '1 life', 'No lives'][index]);
      expect(shown.children).toHaveLength(3);
      expect(shown.querySelectorAll('[data-full]')).toHaveLength([2, 3, 1, 0][index]);
    });
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Tūī(you)');
    expect(rows[1]).toHaveTextContent('Kererū');
  });
});

describe('SurvivalRoundNote', () => {
  it('names the suburb', () => {
    render(<SurvivalRoundNote match={survival(1, [pin(1, true, false, 40)])} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^That was Ponsonby\.$/);
  });

  it('marks each player right or wrong', () => {
    const guesses = [pin(1, true, false, 40), pin(2, false, true, 900), pin(3, false, true, null)];
    render(<SurvivalRoundNote match={survival(2, guesses)} me="p1" />);

    [
      ['Tūī', 'Right'],
      ['Kererū', 'Wrong'],
      ['Ruru', 'Wrong'],
    ].forEach(([player, mark], index) => {
      expect(marks()[index]).toHaveTextContent(player);
      expect(within(marks()[index]).getByRole('img', { name: mark })).toBeInTheDocument();
    });
  });

  it('puts “farthest pin” beside a right player who lost a life for distance', () => {
    const guesses = [pin(1, true, true, 2_000), pin(2, false, true, 900), pin(3, true, false, 40)];
    render(<SurvivalRoundNote match={survival(6, guesses)} me="p1" />);

    expect(marks()[0]).toHaveTextContent('farthest pin');
    expect(screen.getAllByText('farthest pin')).toHaveLength(1);
  });

  it('counts no guess as the farthest pin', () => {
    const guesses = [pin(1, false, true, 9_000), pin(2, false, true, null), pin(3, true, false, 40)];
    render(<SurvivalRoundNote match={survival(7, guesses)} me="p1" />);

    expect(marks()[1]).toHaveTextContent('farthest pin');
    expect(screen.getAllByText('farthest pin')).toHaveLength(1);
  });

  it('passes over a farther pin that cost nothing, as that of one who left', () => {
    const guesses = [pin(1, false, false, 9_000), pin(2, false, true, 900)];
    render(<SurvivalRoundNote match={survival(6, guesses)} me="p1" />);

    expect(marks()[1]).toHaveTextContent('farthest pin');
    expect(marks()[0]).not.toHaveTextContent('farthest pin');
  });

  it('has no farthest pin before round 6', () => {
    const guesses = [pin(1, true, false, 40), pin(2, false, true, 900)];
    render(<SurvivalRoundNote match={survival(5, guesses)} me="p1" />);

    expect(screen.queryByText('farthest pin')).not.toBeInTheDocument();
  });
});
