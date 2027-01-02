import { act, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchHud } from './MatchHud';
import { iso, matchState, START } from './testMatch';

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => void vi.useRealTimers());

const onLeave = () => Promise.resolve();
const hud = (overrides = {}, offsetMs = 0) => (
  <MatchHud match={matchState(overrides)} offsetMs={offsetMs} heading={90} roundRef={null} onLeave={onLeave}>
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
