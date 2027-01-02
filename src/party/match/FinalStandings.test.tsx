import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { MatchState } from '../../lib/partyTypes';
import { FinalStandings } from './FinalStandings';
import { overState, player, rankedOver, rankedResult } from './testMatch';

type Props = Parameters<typeof FinalStandings>[0];

function RankedStop() {
  return <h1>Ranked {JSON.stringify(useLocation().state)}</h1>;
}

function renderFinal(match: MatchState, overrides: Partial<Props> = {}) {
  const props = { onRematch: vi.fn(), onClaimHost: vi.fn(), onLeave: vi.fn().mockResolvedValue(undefined) };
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
            hostAway={false}
            claiming={false}
            returning={false}
            error={null}
            headingRef={null}
            {...props}
            {...overrides}
          />
        ),
      },
      { path: '/party', element: <h1>Start or join</h1> },
      { path: '/ranked', element: <RankedStop /> },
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
      'Nobody was guessing, so the match was called off.',
    );
    expect(screen.queryByText('Winner')).not.toBeInTheDocument();
    expect(screen.queryByText(/XP/)).not.toBeInTheDocument();
  });

  const rowTexts = () =>
    within(screen.getByTestId('match-final'))
      .getAllByRole('listitem')
      .map((row) => row.textContent);

  it('shows the health that decided a duel, with the points beside it', () => {
    renderFinal(
      overState({
        mode: 'duel',
        players: [
          player(1, { place: 2, health: 0, totalScore: 3_943 }),
          player(2, { place: 1, health: 447, totalScore: 3_496 }),
        ],
      }),
    );
    expect(rowTexts()).toEqual([
      '1KKererū 3,496 pointsWinner447 health',
      '2TTūī (you)3,943 points0 health',
    ]);
  });

  it('shows the teams of a team duel, with their health, and names the team that won', () => {
    renderFinal(
      overState({
        mode: 'team_duel',
        players: [
          player(1, { place: 2, team: 1, totalScore: 10 }),
          player(2, { place: 1, team: 2, totalScore: 20 }),
          player(3, { place: 3, team: 1, totalScore: 1, left: true }),
        ],
        teams: [
          { team: 1, health: 0 },
          { team: 2, health: 5_200 },
        ],
        winningTeam: 2,
      }),
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Team 2 won');
    expect(rowTexts()).toEqual([
      '1KKererū Team 2 · 20 pointsWinner5,200 health',
      '2TTūī (you)Team 1 · 10 points0 health',
      '3RRuru Team 1 · 1 pointLeft',
    ]);
  });

  it.each([
    ['survival', { lives: 2 }, '2 lives'],
    ['last_standing', {}, 'Still in'],
  ] as const)('shows who was left in %s, and when the others went out', (mode, winner, standing) => {
    renderFinal(
      overState({
        mode,
        players: [
          player(1, { place: 2, eliminatedRound: 4, totalScore: 900 }),
          player(2, { place: 1, totalScore: 700, ...winner }),
        ],
      }),
    );
    expect(rowTexts()).toEqual([
      `1KKererū 700 pointsWinner${standing}`,
      '2TTūī (you)900 pointsOut in round 4',
    ]);
  });

  it('says in Live Classic who left, and so comes after those with less', () => {
    renderFinal(
      overState({
        players: [
          player(1, { place: 1, totalScore: 100 }),
          player(2, { place: 2, totalScore: 200, left: true }),
        ],
        winners: ['p1'],
      }),
    );
    expect(rowTexts()).toEqual(['1TTūī (you)Winner100', '2KKererū Left200']);
  });

  it('lets another player take over from a host who is away', async () => {
    const { onClaimHost, user } = renderFinal(overState(), {
      isHost: false,
      hostName: 'Kererū',
      hostAway: true,
    });
    expect(screen.getByText('Kererū is away.')).toBeInTheDocument();
    expect(screen.queryByText(/^Waiting for/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Take over as host' }));
    expect(onClaimHost).toHaveBeenCalledOnce();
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

  it('has no ranked line and no way to another opponent after a party’s match', () => {
    renderFinal(overState({ mode: 'duel' }));
    expect(screen.queryByTestId('ranked-change')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ranked-again')).not.toBeInTheDocument();
  });

  describe('of a ranked match', () => {
    it.each([true, false])('has the change of rating, and nothing of a lobby (host: %s)', (isHost) => {
      renderFinal(rankedOver(), { isHost, hostAway: true });

      expect(screen.getByTestId('ranked-change')).toHaveTextContent(/^Rating 1,016 \(\+16\)$/);
      expect(screen.getByText('+200 XP')).toBeInTheDocument();
      expect(screen.queryByTestId('match-rematch')).not.toBeInTheDocument();
      expect(screen.queryByTestId('claim-host')).not.toBeInTheDocument();
      expect(screen.queryByText(/Waiting for|is away|lobby/)).not.toBeInTheDocument();
    });

    it('goes on to look for another opponent', async () => {
      const { user } = renderFinal(rankedOver());
      await user.click(screen.getByTestId('ranked-again'));
      expect(await screen.findByText('Ranked {"find":true}')).toBeInTheDocument();
    });

    it('is left for the ranked page', async () => {
      const { onLeave, user } = renderFinal(rankedOver());
      await user.click(screen.getByRole('button', { name: 'Leave' }));
      expect(onLeave).toHaveBeenCalledOnce();
      expect(await screen.findByText('Ranked null')).toBeInTheDocument();
    });

    it('marks no winner when it is a draw', () => {
      renderFinal(rankedOver({ winners: ['p1', 'p2'], ranked: rankedResult([0, 0]) }));
      expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('It’s a draw');
      expect(screen.queryByText('Winner')).not.toBeInTheDocument();
    });

    it('says why a match counts as lost when Street View has failed once too often', () => {
      const players = [player(1, { left: true, place: 2 }), player(2, { place: 1 })];
      renderFinal(rankedOver({ winners: ['p2'], players, ranked: rankedResult([-16, 16]) }));
      expect(screen.getByText(/^Street View wasn’t available for you\./)).toHaveTextContent(
        'After that, it counts as a loss.',
      );
    });

    it('says that a void one has no result, and gives no XP', () => {
      const ranked = rankedResult([0, 0], { voided: true });
      renderFinal(rankedOver({ winners: null, xpGained: 0, ranked }));

      expect(
        screen.getByText('No result. Street View wasn’t available, so nobody’s rating changed.'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('ranked-change')).toHaveTextContent(/^Rating 1,000 \(no change\)$/);
      expect(screen.queryByText(/XP/)).not.toBeInTheDocument();
      expect(screen.getByTestId('ranked-again')).toBeInTheDocument();
    });
  });

  it('says when going back did not work', () => {
    renderFinal(overState(), { error: 'That didn’t work. Try again.' });
    expect(screen.getByRole('alert')).toHaveTextContent('That didn’t work. Try again.');
  });
});
