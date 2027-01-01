import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Scoreboard } from './Scoreboard';
import { matchState, player } from './testMatch';

const ALL = ['p1', 'p2', 'p3', 'p4'];

describe('Scoreboard', () => {
  it('lists every player with their total and a tick on those who have guessed', () => {
    const players = [
      player(1, { totalScore: 4_200 }),
      player(2, { hasGuessed: true }),
      player(3),
      player(4),
    ];
    render(<Scoreboard match={matchState({ players })} me="p1" onlineIds={ALL} />);

    const rows = screen.getAllByTestId('match-player');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('Tūī');
    expect(rows[0]).toHaveTextContent('(you)');
    expect(rows[0]).toHaveTextContent('4,200');
    expect(rows[1]).toHaveTextContent('Kererū');
    expect(within(rows[1]).getByText('has guessed')).toBeInTheDocument();
    expect(screen.getAllByText('has guessed')).toHaveLength(1);
  });

  it('says who has left, who is out and who is away', () => {
    const players = [
      player(1),
      player(2, { left: true, inMatch: false }),
      player(3, { eliminatedRound: 2 }),
      player(4),
    ];
    render(<Scoreboard match={matchState({ players })} me="p1" onlineIds={['p1']} />);

    const rows = screen.getAllByTestId('match-player');
    expect(rows[1]).toHaveTextContent('left');
    expect(rows[2]).toHaveTextContent('out');
    expect(rows[3]).toHaveTextContent('away');
    expect(rows[0]).not.toHaveTextContent(/left|out|away/);
  });

  it('calls nobody away while it cannot tell who is here', () => {
    render(<Scoreboard match={matchState()} me="p1" onlineIds={[]} />);
    expect(screen.queryByText('away')).not.toBeInTheDocument();
  });

  it('strikes through the name of one who is out', () => {
    const players = [player(1), player(2, { eliminatedRound: 2 }), player(3)];
    render(<Scoreboard match={matchState({ players })} me="p1" onlineIds={ALL} />);

    expect(screen.getByText('Kererū')).toHaveClass('line-through');
    expect(screen.getByText('Tūī')).not.toHaveClass('line-through');
  });
});
