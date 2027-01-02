import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatchState, RoundResult } from '../../lib/partyTypes';
import {
  iso,
  matchState,
  player,
  rankedResult,
  resultsState,
  roundResult,
  START,
} from '../match/testMatch';
import { DuelRoundNote, DuelStatus } from './DuelPanel';

const SETTINGS = { movement: 'move', timeLimitS: 60, rounds: 5 } as const;
const DUELLERS = [player(1, { health: 6_000 }), player(2, { health: 4_200 })];

/** A Duel whose round started at START and so ends 63 s later, unless a guess cuts it short. */
function duel(overrides: Partial<MatchState> = {}): MatchState {
  return matchState({
    mode: 'duel',
    settings: SETTINGS,
    totalRounds: null,
    players: DUELLERS,
    startedAt: iso(START),
    deadline: iso(START + 63_000),
    ...overrides,
  });
}

const team = (n: number, side: 1 | 2, overrides = {}) => player(n, { team: side, ...overrides });
const TEAM_PLAYERS = [team(1, 1), team(2, 2), team(3, 1), team(4, 2)];
const TEAMS = [
  { team: 1 as const, health: 6_000 },
  { team: 2 as const, health: 4_200 },
];
const teamDuel = (overrides: Partial<MatchState> = {}) =>
  duel({ mode: 'team_duel', players: TEAM_PLAYERS, teams: TEAMS, ...overrides });

const results = (match: MatchState, damage: RoundResult['damage']) =>
  resultsState({ ...match, phase: 'results', result: roundResult({ damage }) });

const WEKA_FIRST = 'Weka guessed first: the clock was cut to 20 seconds';
const bars = () => screen.getAllByTestId('health-bar').map((bar) => bar.textContent);
const falls = () =>
  screen.getAllByRole('progressbar').map((bar) => {
    const { style } = bar.firstElementChild as HTMLElement;
    return [style.getPropertyValue('--from'), style.getPropertyValue('--to')];
  });

afterEach(() => void vi.useRealTimers());

describe('DuelStatus', () => {
  it('has two health bars out of 6,000, the caller’s first', () => {
    render(<DuelStatus match={duel()} me="p2" />);

    expect(bars()).toEqual(['Kererū (you)4,200 of 6,000', 'Tūī6,000 of 6,000']);
  });

  it('has both ratings by the bars of a ranked duel', () => {
    const ranked = rankedResult();
    ranked.players[1].rating = 1_084;
    render(<DuelStatus match={duel({ ranked })} me="p2" />);

    expect(bars()).toEqual([
      'Kererū (you)Rating 1,0844,200 of 6,000',
      'TūīRating 1,0006,000 of 6,000',
    ]);
  });

  it('keeps the match’s order for one who only watches', () => {
    render(<DuelStatus match={duel()} me="p5" />);
    expect(bars()).toEqual(['Tūī6,000 of 6,000', 'Kererū4,200 of 6,000']);
  });

  it('says what damage is multiplied by, once it is more than once', () => {
    const { rerender } = render(<DuelStatus match={duel()} me="p1" />);
    expect(screen.queryByText(/Damage/)).not.toBeInTheDocument();

    rerender(<DuelStatus match={duel({ multiplier: 1.5 })} me="p1" />);
    expect(screen.getByText('Damage ×1.5')).toBeInTheDocument();
  });

  it('says who has guessed once that has shortened the round', () => {
    const guessed = [DUELLERS[0], player(2, { health: 4_200, hasGuessed: true })];
    const { rerender } = render(<DuelStatus match={duel()} me="p1" />);
    const line = screen.getByRole('status');
    expect(line).toBeEmptyDOMElement();

    rerender(
      <DuelStatus match={duel({ players: guessed, deadline: iso(START + 25_000) })} me="p1" />,
    );
    expect(line).toHaveTextContent(/^Kererū guessed first: the clock was cut to 15 seconds$/);

    rerender(
      <DuelStatus match={duel({ players: guessed, deadline: iso(START + 25_000) })} me="p2" />,
    );
    expect(line).toHaveTextContent(/^You guessed first: the clock was cut to 15 seconds$/);
  });

  it('says nothing of a guess that left the deadline alone', () => {
    const guessed = [player(1, { health: 6_000, hasGuessed: true }), DUELLERS[1]];
    render(<DuelStatus match={duel({ players: guessed })} me="p1" />);
    expect(screen.queryByText(/guessed first/)).not.toBeInTheDocument();
  });

  it('gives a team 20 seconds, and keeps the first guesser’s name', () => {
    const guessedBy = (...ids: string[]) =>
      teamDuel({
        players: TEAM_PLAYERS.map((p) => ({ ...p, hasGuessed: ids.includes(p.playerId) })),
        deadline: iso(START + 30_000),
      });
    const { rerender } = render(<DuelStatus match={guessedBy('p4')} me="p1" />);
    expect(screen.getByRole('status')).toHaveTextContent(WEKA_FIRST);

    rerender(<DuelStatus match={guessedBy('p4', 'p2')} me="p1" />);
    expect(screen.getByRole('status')).toHaveTextContent(WEKA_FIRST);
  });

  it('groups players under their team, with a bar for each team, the caller’s first', () => {
    render(<DuelStatus match={teamDuel()} me="p4" />);

    expect(bars()).toEqual([
      'Team 2 (yours)4,200 of 6,000Kererū, Weka',
      'Team 16,000 of 6,000Tūī, Ruru',
    ]);
  });
});

describe('DuelRoundNote', () => {
  it('says who takes the damage, and drops their bar by it', () => {
    const match = results(duel(), { toPlayer: 'p2', toTeam: null, amount: 1_800 });
    render(<DuelRoundNote match={match} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^Kererū takes 1,800 damage$/);
    expect(bars()).toEqual(['Tūī (you)6,000 of 6,000', 'Kererū4,200 of 6,000']);
    expect(falls()).toEqual([
      ['100%', '100%'],
      ['100%', '70%'],
    ]);
  });

  it('lets no bar fall from more than full', () => {
    const players = [player(1, { health: 6_000 }), player(2, { health: 5_500 })];
    const match = results(duel({ players }), { toPlayer: 'p2', toTeam: null, amount: 1_800 });
    render(<DuelRoundNote match={match} me="p1" />);
    expect(falls()[1][0]).toBe('100%');
  });

  it('has both ratings by the bars of a ranked duel', () => {
    render(<DuelRoundNote match={results(duel({ ranked: rankedResult() }), null)} me="p1" />);
    expect(screen.getAllByText('Rating 1,000')).toHaveLength(2);
  });

  it('is in a region that a screen reader knows before its words come', async () => {
    vi.useFakeTimers();
    const match = results(duel(), { toPlayer: 'p2', toTeam: null, amount: 1_800 });
    render(<DuelRoundNote match={match} me="p1" />);
    const region = screen.getByRole('status');
    const words = () => screen.getByText('Kererū takes 1,800 damage');
    expect(region).toContainElement(words());
    expect(words()).toHaveAttribute('aria-hidden', 'true');

    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole('status')).toBe(region);
    expect(words()).not.toHaveAttribute('aria-hidden');
  });

  it('lets no bar fall for damage that took a side to none: how much it had is not known', () => {
    const players = [player(1, { health: 6_000 }), player(2, { health: 0 })];
    const match = results(duel({ players }), { toPlayer: 'p2', toTeam: null, amount: 5_000 });
    render(<DuelRoundNote match={match} me="p1" />);

    expect(falls()).toEqual([
      ['100%', '100%'],
      ['0%', '0%'],
    ]);
  });

  it('says so when there is no damage', () => {
    render(<DuelRoundNote match={results(duel(), null)} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^No damage this round\.$/);
    expect(falls()).toEqual([
      ['100%', '100%'],
      ['70%', '70%'],
    ]);
  });

  it('names the team that takes the damage', () => {
    const match = results(teamDuel(), { toPlayer: null, toTeam: 2, amount: 900 });
    render(<DuelRoundNote match={match} me="p1" />);

    expect(screen.getByRole('status')).toHaveTextContent(/^Team 2 takes 900 damage$/);
    expect(falls()).toEqual([
      ['100%', '100%'],
      ['85%', '70%'],
    ]);
  });
});
