import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Strip } from './Strip';

/** jsdom lays nothing out, so the sizes are made up. */
function sized(scrollWidth: number, clientWidth: number) {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
}

afterEach(() => vi.restoreAllMocks());

const strip = () => screen.getByRole('list', { name: 'Players' });

describe('Strip', () => {
  it('is a Tab stop while some of it is out of sight, so that the arrow keys can scroll it', () => {
    sized(500, 344);
    const { rerender } = render(<Strip label="Players" count={10}>one</Strip>);
    expect(strip()).toHaveAttribute('tabindex', '0');

    sized(300, 344);
    rerender(<Strip label="Players" count={10}>two</Strip>);
    expect(strip()).not.toHaveAttribute('tabindex');
  });
});
