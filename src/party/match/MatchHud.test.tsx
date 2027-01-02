import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchHud } from './MatchHud';
import { iso, matchState, rankedGuessing, START } from './testMatch';

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => void vi.useRealTimers());

const onLeave = () => Promise.resolve();
const NO_TRAIL = { canUndo: false, marked: false };
const hud = (overrides = {}, offsetMs = 0) => (
  <MatchHud
    match={matchState(overrides)}
    offsetMs={offsetMs}
    heading={90}
    trail={NO_TRAIL}
    roundRef={null}
    onLeave={onLeave}
  >
    <p>The scoreboard</p>
  </MatchHud>
);
const show = (ui: ReactElement) => render(ui, { wrapper: MemoryRouter });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('MatchHud', () => {
  it('shows the round, the way faced and what is put under them', () => {
    show(hud({ roundNo: 2 }));

    expect(screen.getByTestId('match-round')).toHaveTextContent(/^Round 2 of 5$/);
    expect(screen.getByTestId('compass')).toHaveAccessibleName(/^Facing east/);
    expect(screen.getByText('The scoreboard')).toBeInTheDocument();
  });

  it('has the ways back along the street that it is given', () => {
    const ways = { onReturnToStart: vi.fn(), onStepBack: vi.fn(), onToggleMark: vi.fn() };
    show(
      <MatchHud
        match={matchState()}
        offsetMs={0}
        heading={90}
        trail={{ canUndo: true, marked: false }}
        roundRef={null}
        onLeave={onLeave}
        {...ways}
      >
        <p>The scoreboard</p>
      </MatchHud>,
    );

    for (const name of ['Back to start', 'Step back', 'Mark this spot'])
      fireEvent.click(screen.getByRole('button', { name }));
    for (const way of Object.values(ways)) expect(way).toHaveBeenCalledOnce();
  });

  it('has none of them where the player cannot move', () => {
    show(hud());
    expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument();
  });

  it('asks before a ranked match is left, and says what it costs', () => {
    show(hud(rankedGuessing()));
    fireEvent.click(screen.getByRole('button', { name: 'Leave match' }));
    expect(
      screen.getByRole('group', { name: 'Leave? This match will count as a loss.' }),
    ).toBeInTheDocument();
  });

  it('counts down once a second to none', async () => {
    show(hud());
    const clock = screen.getByTestId('match-clock');
    expect(clock).toHaveTextContent(/^0:30$/);

    await advance(999);
    expect(clock).toHaveTextContent(/^0:30$/);
    await advance(1);
    expect(clock).toHaveTextContent(/^0:29$/);
    await advance(40_000);
    expect(clock).toHaveTextContent(/^0$/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says once that ten seconds are left', async () => {
    show(hud());
    expect(screen.queryByText('Ten seconds left')).not.toBeInTheDocument();
    await advance(20_000);
    expect(screen.getByTestId('match-clock')).toHaveTextContent(/^10$/);
    expect(screen.getByText('Ten seconds left')).toHaveAttribute('aria-live', 'polite');
  });

  it('a changed deadline updates the clock', async () => {
    const { rerender } = show(hud());
    await advance(500);

    rerender(hud({ deadline: iso(START + 15_500) }));

    expect(screen.getByTestId('match-clock')).toHaveTextContent(/^0:15$/);
  });

  it('the clock is right with the device clock 40 s fast', () => {
    vi.setSystemTime(START + 40_000);
    show(hud({}, -40_000));
    expect(screen.getByTestId('match-clock')).toHaveTextContent(/^0:30$/);
  });

  it.each(['duel', 'team_duel'] as const)(
    'turns the clock to the accent colour once a guess has shortened a %s round',
    (mode) => {
      const startedAt = iso(START);
      const { rerender } = show(hud({ mode, startedAt, deadline: iso(START + 93_000) }));
      expect(screen.getByTestId('match-clock')).not.toHaveClass('bg-accent');

      rerender(hud({ mode, startedAt, deadline: iso(START + 15_000) }));
      expect(screen.getByTestId('match-clock')).toHaveClass('bg-accent', 'text-on-accent');
    },
  );

  it('keeps that colour in the last ten seconds', async () => {
    show(hud({ mode: 'duel', startedAt: iso(START), deadline: iso(START + 15_000) }));
    await advance(6_000);
    expect(screen.getByTestId('match-clock')).toHaveTextContent(/^9$/);
    expect(screen.getByTestId('match-clock')).toHaveClass('bg-accent');
  });

  it('leaves the clock of another mode as it was', () => {
    show(hud({ startedAt: iso(START), deadline: iso(START + 15_000) }));
    expect(screen.getByTestId('match-clock')).not.toHaveClass('bg-accent');
  });
});
