import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DivisionBadge } from './DivisionBadge';

describe('DivisionBadge', () => {
  it('names the division, and takes a class', () => {
    render(<DivisionBadge division="platinum" className="ml-2" />);

    expect(screen.getByText('Platinum').closest('.ml-2')).toHaveTextContent(/^Platinum$/);
  });

  it.each([
    ['bronze', 1],
    ['gold', 3],
    ['diamond', 5],
  ] as const)('has one more bar lit for each division up: %s, %i', (division, lit) => {
    const { container } = render(<DivisionBadge division={division} />);

    expect(container.querySelectorAll('rect')).toHaveLength(5);
    expect(container.querySelectorAll('rect[data-lit]')).toHaveLength(lit);
  });
});
