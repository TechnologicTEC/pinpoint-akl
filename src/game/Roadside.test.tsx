import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Roadside } from './Roadside';

afterEach(() => vi.restoreAllMocks());

/** jsdom lays nothing out, so the test says where the edges are. */
function layOut({ contentBottom, footerTop }: { contentBottom: number; footerTop: number }) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const isFooter = (this as HTMLElement).dataset.testid === 'roadside-footer';
    return isFooter ? new DOMRect(0, footerTop, 0, 0) : new DOMRect(0, contentBottom, 0, 0);
  });
}

it('fades above the footer for as long as there is more below', () => {
  layOut({ contentBottom: 500, footerTop: 300 });
  render(
    <div data-testid="panel">
      <Roadside sign={<p>Sign</p>} more={<p>More</p>}>
        <p>Footer</p>
      </Roadside>
    </div>,
  );
  expect(screen.getByTestId('roadside-fade')).toHaveClass('opacity-100');

  layOut({ contentBottom: 300, footerTop: 300 });
  act(() => void screen.getByTestId('panel').dispatchEvent(new Event('scroll')));
  expect(screen.getByTestId('roadside-fade')).toHaveClass('opacity-0');
});
