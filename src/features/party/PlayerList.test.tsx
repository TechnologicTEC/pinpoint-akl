import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PlayerList } from './PlayerList';
import { member } from './testState';

const members = [
  member(1, { nickname: 'Tūī', level: 4, isHost: true }),
  member(2, { nickname: 'Kererū', level: 12, isMe: true, ready: false }),
];

function renderList(overrides: Partial<Parameters<typeof PlayerList>[0]> = {}) {
  const onTeam = vi.fn();
  render(
    <PlayerList
      members={members}
      onlineIds={['p1']}
      teams={false}
      onTeam={onTeam}
      {...overrides}
    />,
  );
  const rows = screen.getAllByTestId('lobby-player').map((row) => within(row));
  return { rows, onTeam, user: userEvent.setup() };
}

describe('PlayerList', () => {
  it('shows each player with their level, and marks the host and yourself', () => {
    const { rows } = renderList();

    expect(rows).toHaveLength(2);
    expect(rows[0].getByText('Tūī')).toBeInTheDocument();
    expect(rows[0].getByText('Level 4')).toBeInTheDocument();
    expect(rows[0].getByText('Host')).toBeInTheDocument();
    expect(rows[0].queryByText('(you)')).not.toBeInTheDocument();
    expect(rows[1].getByText('Kererū')).toBeInTheDocument();
    expect(rows[1].getByText('Level 12')).toBeInTheDocument();
    expect(rows[1].queryByText('Host')).not.toBeInTheDocument();
    expect(rows[1].getByText('(you)')).toBeInTheDocument();
  });

  it('says who is online and who is away, not by colour alone', () => {
    const { rows } = renderList({ onlineIds: ['p2'] });

    expect(rows[0].getByText('away')).toBeInTheDocument();
    expect(rows[0].queryByText('online')).not.toBeInTheDocument();
    expect(rows[1].getByText('online')).toBeInTheDocument();
    expect(rows[1].queryByText('away')).not.toBeInTheDocument();
  });

  it.each([[[]], [['p1']]])(
    'says neither while it cannot tell who is here, as you are not in the list: %j',
    (onlineIds) => {
      renderList({ onlineIds });

      expect(screen.queryByText('away')).not.toBeInTheDocument();
      expect(screen.queryByText('online')).not.toBeInTheDocument();
      expect(screen.queryByTitle(/away|online/)).not.toBeInTheDocument();
    },
  );

  it('keeps the names where they are when it learns who is here', () => {
    const room = () => screen.queryAllByTestId('presence').length;
    const props = { members, teams: false, onTeam: vi.fn() };
    const { rerender } = render(<PlayerList {...props} onlineIds={[]} />);
    expect(room()).toBe(2);

    rerender(<PlayerList {...props} onlineIds={['p2']} />);

    expect(room()).toBe(2);
    expect(screen.getByTitle('online')).toBe(screen.getAllByTestId('presence')[1]);
  });

  it('marks who is ready', () => {
    const { rows } = renderList();

    expect(rows[0].getByText('Ready')).toBeInTheDocument();
    expect(rows[1].getByText('Not ready')).toBeInTheDocument();
  });

  it('shows no teams outside Team Duel', () => {
    renderList();

    expect(screen.queryByText(/team/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    [1, 2],
    [2, 1],
  ] as const)('in Team Duel, shows the teams and moves you from %i to %i', async (from, to) => {
    const { rows, onTeam, user } = renderList({
      teams: true,
      members: [
        { ...members[0], team: 2 },
        { ...members[1], team: from },
      ],
    });
    expect(rows[0].getByText('Team 2')).toBeInTheDocument();
    expect(rows[1].getByText(`Team ${from}`)).toBeInTheDocument();
    // Only your own team is yours to change.
    expect(rows[0].queryByRole('button')).not.toBeInTheDocument();

    await user.click(rows[1].getByRole('button', { name: `Switch to team ${to}` }));

    expect(onTeam).toHaveBeenCalledWith(to);
  });
});

describe('PlayerList: telling a screen reader who comes and goes', () => {
  const third = member(3, { nickname: 'Pīwakawaka' });

  function renderChanging(first: Parameters<typeof PlayerList>[0]['members']) {
    const list = (shown: typeof first) => (
      <PlayerList members={shown} onlineIds={[]} teams={false} onTeam={vi.fn()} />
    );
    const { rerender } = render(list(first));
    return { status: screen.getByRole('status'), show: (next: typeof first) => rerender(list(next)) };
  }

  it('has a status region from the start, with nothing to say', () => {
    const { status } = renderChanging(members);

    expect(status).toBeEmptyDOMElement();
    expect(status).toHaveClass('sr-only');
  });

  it('names who joins and who leaves, ready or not', () => {
    const { status, show } = renderChanging(members);

    show([...members, third]);
    expect(status).toHaveTextContent(/^Pīwakawaka joined\.$/);

    // A new snapshot with the same people in it says nothing new.
    show([members[0], { ...members[1], ready: true }, third]);
    expect(status).toHaveTextContent(/^Pīwakawaka joined\.$/);

    // Tūī was ready, so the note about who is not would not have changed.
    show([members[1], third]);
    expect(status).toHaveTextContent(/^Tūī left\.$/);
  });

  it('tells you when you become the host', () => {
    const { status, show } = renderChanging(members);

    show([{ ...members[1], isHost: true }, third]);

    expect(status).toHaveTextContent(/^Pīwakawaka joined\. Tūī left\. You’re now the host\.$/);
  });
});
