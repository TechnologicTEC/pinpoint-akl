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

  it('has you first, whatever the order, and as “You” where a name would be cut short', () => {
    render(<Scoreboard match={matchState()} me="p4" onlineIds={ALL} />);

    const names = screen.getAllByTestId('match-player').map((row) => row.textContent);
    expect(names.map((name) => /Tūī|Kererū|Ruru|Weka/.exec(name)?.[0])).toEqual([
      'Weka',
      'Tūī',
      'Kererū',
      'Ruru',
    ]);
    // One of the two shows, by the width of the screen.
    expect(screen.getByText('You')).toHaveClass('md:hidden');
    expect(screen.getByText('Weka')).toHaveClass('max-md:hidden');
    // The colours go by the match's own order, as on the map.
    const badge = within(screen.getAllByTestId('match-player')[0]).getByText('W');
    expect(badge.style.backgroundColor).toBe('var(--color-player-4)');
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
