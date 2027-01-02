import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MatchState, RoundGuess } from '../../lib/partyTypes';
import { guessOf, matchState, player, resultsState, roundResult } from '../match/testMatch';
import { SurvivalRoundNote, SurvivalStatus } from './SurvivalPanel';

const SUBURB = { id: 's1', name: 'Ponsonby', paths: [] };

const pin = (
  n: number,
  correct: boolean,
  livesLost: number,
  distanceM: number | null,
): RoundGuess => ({ ...guessOf(n, 100, distanceM), correct, livesLost, lifeLost: livesLost > 0 });

const survival = (roundNo: number, guesses: RoundGuess[], overrides: Partial<MatchState> = {}) =>
  resultsState({
    mode: 'survival',
    totalRounds: null,
    roundNo,
    result: roundResult({ roundNo, actualSuburb: SUBURB, guesses }),
    ...overrides,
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

  it('has yours first, where a phone shows them without scrolling', () => {
    const players = [player(1, { lives: 3 }), player(2, { lives: 3 }), player(3, { lives: 1 })];
    render(<SurvivalStatus match={matchState({ mode: 'survival', players })} me="p3" />);

    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0]).getByText('You')).toBeInTheDocument();
    expect(within(rows[0]).getByTestId('lives')).toHaveAccessibleName('1 life');
    expect(rows[1]).toHaveTextContent('Tūī');
  });
});

describe('SurvivalRoundNote', () => {
  it('names the suburb', () => {
    render(<SurvivalRoundNote match={survival(1, [pin(1, true, 0, 40)])} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^That was Ponsonby\.$/);
  });

  it('marks each player right or wrong', () => {
    const guesses = [pin(1, true, 0, 40), pin(2, false, 1, 900), pin(3, false, 1, null)];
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

  it('says what each player lost, and what they have left', () => {
    const guesses = [
      pin(1, true, 0, 40),
      pin(2, false, 1, 900),
      pin(3, false, 1, 1_500),
      pin(4, false, 1, 2_000),
    ];
    const players = [3, 1, 2, 0].map((lives, i) => player(i + 1, { lives }));
    const match = survival(3, guesses, { players });
    render(<SurvivalRoundNote match={match} me="p1" />);

    const lives = screen.getAllByTestId('lives');
    ['3 lives', '1 life', '2 lives', 'No lives'].forEach((text, i) =>
      expect(lives[i]).toHaveAccessibleName(text),
    );
    expect(marks()[0]).not.toHaveTextContent('loses');
    expect(marks()[1]).toHaveTextContent('loses a life');
  });

  it('counts two lives for a wrong pin that is the farthest as well', () => {
    const guesses = [pin(1, true, 1, 2_000), pin(2, false, 2, 2_000), pin(3, false, 1, 40)];
    render(<SurvivalRoundNote match={survival(6, guesses)} me="p1" />);

    expect(marks()[0]).toHaveTextContent('farthest pinloses a life');
    expect(marks()[1]).toHaveTextContent('farthest pinloses 2 lives');
    expect(marks()[2]).toHaveTextContent('loses a life');
  });

  it('counts one life for a wrong farthest pin of a player who had only one', () => {
    const guesses = [pin(1, true, 0, 40), { ...pin(2, false, 1, 2_000), eliminated: true }];
    render(<SurvivalRoundNote match={survival(6, guesses)} me="p1" />);

    expect(marks()[1]).toHaveTextContent('farthest pinloses a life');
  });

  it('says that the player who was spared keeps their last life', () => {
    const guesses = [pin(1, false, 0, 900), { ...pin(2, false, 1, 2_000), eliminated: true }];
    const players = [player(1, { lives: 1 }), player(2, { lives: 0, eliminatedRound: 3 })];
    render(<SurvivalRoundNote match={survival(3, guesses, { players })} me="p1" />);

    expect(marks()[0]).toHaveTextContent('keeps their last life');
    expect(marks()[0]).not.toHaveTextContent('loses');
    expect(marks()[1]).toHaveTextContent('loses a life');
    expect(screen.getAllByText('keeps their last life')).toHaveLength(1);
  });

  it('counts the spared player among the farthest when nobody had a pin', () => {
    const guesses = [pin(1, false, 0, null), { ...pin(2, false, 1, null), eliminated: true }];
    render(<SurvivalRoundNote match={survival(6, guesses)} me="p1" />);

    expect(screen.getAllByText('farthest pin')).toHaveLength(2);
  });

  it('says who is out', () => {
    const guesses = [pin(1, true, 0, 40), { ...pin(3, false, 1, 900), eliminated: true }];
    render(<SurvivalRoundNote match={survival(3, guesses)} me="p1" />);

    expect(screen.getByText('Ruru is out.')).toBeInTheDocument();
  });

  it('puts “farthest pin” beside a right player who lost a life for distance', () => {
    const guesses = [pin(1, true, 1, 2_000), pin(2, false, 1, 900), pin(3, true, 0, 40)];
    render(<SurvivalRoundNote match={survival(6, guesses)} me="p1" />);

    expect(marks()[0]).toHaveTextContent('farthest pin');
    expect(screen.getAllByText('farthest pin')).toHaveLength(1);
  });

  it('counts no guess as the farthest pin', () => {
    const guesses = [pin(1, false, 1, 9_000), pin(2, false, 1, null), pin(3, true, 0, 40)];
    render(<SurvivalRoundNote match={survival(7, guesses)} me="p1" />);

    expect(marks()[1]).toHaveTextContent('farthest pin');
    expect(screen.getAllByText('farthest pin')).toHaveLength(1);
  });

  it('passes over a farther pin that cost nothing, as that of one who left', () => {
    const guesses = [pin(1, false, 0, 9_000), pin(2, false, 1, 900)];
    const players = [player(1, { lives: 1, left: true }), player(2, { lives: 2 })];
    render(<SurvivalRoundNote match={survival(6, guesses, { players })} me="p2" />);

    expect(marks()[1]).toHaveTextContent('farthest pin');
    expect(marks()[0]).not.toHaveTextContent('farthest pin');
    expect(marks()[0]).not.toHaveTextContent('last life');
  });

  it('has no farthest pin before round 6', () => {
    const guesses = [pin(1, true, 0, 40), pin(2, false, 1, 900)];
    render(<SurvivalRoundNote match={survival(5, guesses)} me="p1" />);

    expect(screen.queryByText('farthest pin')).not.toBeInTheDocument();
  });
});
