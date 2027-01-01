import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { MatchState } from '../../lib/partyTypes';
import { FinalStandings } from './FinalStandings';
import { overState, player } from './testMatch';

type Props = Parameters<typeof FinalStandings>[0];

function renderFinal(match: MatchState, overrides: Partial<Props> = {}) {
  const props = { onRematch: vi.fn(), onLeave: vi.fn().mockResolvedValue(undefined) };
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <FinalStandings
            match={match}
            me="p1"
            isHost
            hostName="Tūī"
            returning={false}
            error={null}
            headingRef={null}
            {...props}
            {...overrides}
          />
        ),
      },
      { path: '/party', element: <h1>Start or join</h1> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return { ...props, user: userEvent.setup() };
}

describe('FinalStandings', () => {
  it('lists place, name and total in order, with the winner marked', () => {
    renderFinal(overState());

    const rows = within(screen.getByTestId('match-final')).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    [
      ['1', 'Kererū', '21,050', 'Winner'],
      ['2', 'Tūī', '18,200'],
      ['3', 'Weka', '12,345'],
      ['4', 'Ruru', '4,000'],
    ].forEach((parts, index) =>
      parts.forEach((part) => expect(rows[index]).toHaveTextContent(part)),
    );
    expect(screen.getAllByText('Winner')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Kererū won');
    expect(screen.getByText('+100 XP')).toBeInTheDocument();
  });

  it('marks nobody when the match was called off, and gives no XP', () => {
    const match = overState({
      status: 'abandoned',
      winners: null,
      xpGained: null,
      players: [player(1), player(2)],
    });
    renderFinal(match);

    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Nobody guessed for two rounds, so the match was called off.',
    );
    expect(screen.queryByText('Winner')).not.toBeInTheDocument();
    expect(screen.queryByText(/XP/)).not.toBeInTheDocument();
  });

  it('gives the host the way back to the lobby', async () => {
    const { onRematch, user } = renderFinal(overState());

    expect(screen.getByTestId('match-rematch')).toHaveTextContent('Back to lobby');
    await user.click(screen.getByTestId('match-rematch'));

    expect(onRematch).toHaveBeenCalledOnce();
    expect(screen.queryByText(/^Waiting for/)).not.toBeInTheDocument();
  });

  it('has the others wait for the host', () => {
    renderFinal(overState(), { isHost: false, hostName: 'Kererū' });

    expect(screen.getByText('Waiting for Kererū…')).toBeInTheDocument();
    expect(screen.queryByTestId('match-rematch')).not.toBeInTheDocument();
  });

  it.each([true, false])('lets anyone leave the party (host: %s)', async (isHost) => {
    const { onLeave, user } = renderFinal(overState(), { isHost });

    await user.click(screen.getByRole('button', { name: 'Leave party' }));

    expect(onLeave).toHaveBeenCalledOnce();
    expect(await screen.findByText('Start or join')).toBeInTheDocument();
  });

  it('says when going back did not work', () => {
    renderFinal(overState(), { error: 'That didn’t work. Try again.' });
    expect(screen.getByRole('alert')).toHaveTextContent('That didn’t work. Try again.');
  });
});
