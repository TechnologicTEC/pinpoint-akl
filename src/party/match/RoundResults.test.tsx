import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoundResults } from './RoundResults';
import { rankedResults, resultsState, START } from './testMatch';

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => void vi.useRealTimers());

function show(
  match: Parameters<typeof RoundResults>[0]['match'],
  overrides: Partial<Parameters<typeof RoundResults>[0]> = {},
) {
  const onLeave = vi.fn().mockResolvedValue(undefined);
  render(
    <MemoryRouter>
      <RoundResults
        match={match}
        me="p1"
        offsetMs={0}
        headingRef={null}
        error={null}
        onLeave={onLeave}
        {...overrides}
      />
    </MemoryRouter>,
  );
  return { onLeave };
}

describe('RoundResults', () => {
  it('lists the players by the score of the round, with distances, points and totals', () => {
    show(resultsState({ roundNo: 2 }));

    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Round 2 of 5');
    const rows = screen.getAllByTestId('match-result-row').map((row) => row.textContent);
    expect(rows).toHaveLength(4);
    [
      ['Kererū', '120 m', '4,900 points', 'Total 8,800'],
      ['Tūī', '840 m', '4,200 points', 'Total 9,100'],
      ['Weka', '3.2 km', '900 points', 'Total 5,500'],
      ['Ruru', 'No guess', '0 points', 'Total 1,000'],
    ].forEach((parts, index) => parts.forEach((part) => expect(rows[index]).toContain(part)));
  });

  it('counts down to the next round by the server’s clock', async () => {
    vi.setSystemTime(START + 40_000);
    show(resultsState(), { offsetMs: -40_000 });

    expect(screen.getByText('Next round in 8')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByText('Next round in 5')).toBeInTheDocument();
  });

  it.each(['finished', 'abandoned'] as const)(
    'promises the final standings after the last round of any mode (match %s)',
    (status) => {
      show(resultsState({ mode: 'duel', totalRounds: null, roundNo: 3, status }));
      expect(screen.getByText('Final standings in 8')).toBeInTheDocument();
    },
  );

  it.each([
    ['active', 'Leave? This match will count as a loss.'],
    ['finished', 'Leave this match?'],
  ] as const)('asks before a ranked match is left (match %s)', (status, question) => {
    show(rankedResults({ status }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave match' }));
    expect(screen.getByRole('group', { name: question })).toBeInTheDocument();
  });

  it('says what has gone wrong', () => {
    show(resultsState(), { error: 'The game server can’t be reached. Trying again…' });
    expect(screen.getByRole('alert')).toHaveTextContent('Trying again…');
  });

  it('puts a note of the mode above the list', () => {
    show(resultsState(), { note: <p>A note</p> });
    const note = screen.getByText('A note');
    const list = screen.getByRole('list');
    expect(note.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
