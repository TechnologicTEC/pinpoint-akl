import { act, render, screen } from '@testing-library/react';
import { createRef } from 'react';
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

it.each([
  ['behind the footer', 500, 1],
  ['in the fade above the footer', 290, 1],
  ['in sight already', 268, 0],
])('scrolls once to what it is to start at (%s)', (_, contentBottom, times) => {
  layOut({ contentBottom, footerTop: 300 });
  const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView).mockClear();
  const mine = createRef<HTMLParagraphElement>();
  const roadside = (footer: string) => (
    <Roadside startAt={mine} sign={<p ref={mine}>Mine</p>}>
      <p>{footer}</p>
    </Roadside>
  );
  const { rerender } = render(roadside('Next round in 8'));
  rerender(roadside('Next round in 7'));

  expect(scrollIntoView).toHaveBeenCalledTimes(times);
  if (times) expect(scrollIntoView.mock.contexts[0]).toBe(mine.current);
});
