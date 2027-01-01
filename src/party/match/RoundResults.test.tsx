import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoundResults } from './RoundResults';
import { resultsState, START } from './testMatch';

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => void vi.useRealTimers());

describe('RoundResults', () => {
  it('lists the players by the score of the round, with distances, points and totals', () => {
    render(
      <RoundResults match={resultsState({ roundNo: 2 })} me="p1" offsetMs={0} headingRef={null} />,
    );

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
    render(
      <RoundResults match={resultsState()} me="p1" offsetMs={-40_000} headingRef={null} />,
    );

    expect(screen.getByText('Next round in 8')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.getByText('Next round in 5')).toBeInTheDocument();
  });

  it('promises no next round after the last', () => {
    render(
      <RoundResults match={resultsState({ roundNo: 5 })} me="p1" offsetMs={0} headingRef={null} />,
    );
    expect(screen.getByText('Final standings in 8')).toBeInTheDocument();
  });

  it('puts a note of the mode above the list', () => {
    render(
      <RoundResults
        match={resultsState()}
        me="p1"
        offsetMs={0}
        headingRef={null}
        note={<p>A note</p>}
      />,
    );
    const note = screen.getByText('A note');
    const list = screen.getByRole('list');
    expect(note.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
