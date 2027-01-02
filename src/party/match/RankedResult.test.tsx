import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Division } from '../../lib/onlineTypes';
import { RankedResult } from './RankedResult';
import { matchState, overState, rankedOver, rankedResult } from './testMatch';

/** The end of a duel that has taken p1 to `rating` by `change`. */
function ended(rating: number, change: number | null, division: Division) {
  const ranked = rankedResult();
  ranked.players[0] = { playerId: 'p1', rating, change, division };
  return rankedOver({ ranked });
}

describe('RankedResult', () => {
  it.each([
    [1_016, 16, 'Rating 1,016 (+16)'],
    [984, -16, 'Rating 984 (−16)'],
    [1_000, 0, 'Rating 1,000 (no change)'],
    [1_000, null, 'Rating 1,000'],
  ])('has the rating %i and the change %s, with the division', (rating, change, words) => {
    render(<RankedResult match={ended(rating, change, 'silver')} me="p1" />);

    expect(screen.getByTestId('ranked-change').textContent).toBe(words);
    expect(screen.getByText('Silver')).toBeInTheDocument();
    expect(screen.queryByText(/^You’re/)).not.toBeInTheDocument();
  });

  it.each([
    [1_104, 12, 'gold', 'You’re up to Gold.'],
    [1_096, -12, 'silver', 'You’re down to Silver.'],
  ] as const)('says so when %i by %i is another division', (rating, change, division, words) => {
    render(<RankedResult match={ended(rating, change, division)} me="p1" />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('is nothing for a party’s match, on a server from before, or for one not in it', () => {
    const { container, rerender } = render(<RankedResult match={overState()} me="p1" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RankedResult match={matchState({ ranked: undefined })} me="p1" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RankedResult match={rankedOver()} me="p5" />);
    expect(container).toBeEmptyDOMElement();
  });
});
