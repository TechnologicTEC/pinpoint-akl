import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WHOLE_MAP, type MapView } from './mapView';
import { SuburbMap, type MapSuburb } from './SuburbMap';

const suburb = (id: string, more: Partial<MapSuburb> = {}): MapSuburb => ({
  id,
  d: 'M 0 0l 10 0 0 10z',
  spot: { x: 500, y: 475, room: 20 },
  medal: null,
  playable: true,
  ...more,
});

const SUBURBS = [
  suburb('wide', { medal: 'gold' }),
  suburb('narrow', { medal: 'silver', spot: { x: 480, y: 475, room: 4 } }),
  suburb('bare'),
  suburb('closed', { playable: false }),
];

const onPoint = vi.fn();
const onChoose = vi.fn();

function Harness({ shown = null }: { shown?: string | null }) {
  const [view, setView] = useState<MapView>(WHOLE_MAP);
  return (
    <SuburbMap
      suburbs={SUBURBS}
      shown={shown}
      view={view}
      onViewChange={setView}
      onPoint={onPoint}
      onChoose={onChoose}
    />
  );
}

const picture = () => screen.getByRole('img', { name: /a picture of the table/ });
const shape = (id: string) => picture().querySelector(`[data-suburb="${id}"]`)!;
const letters = () => [...picture().querySelectorAll('text')].map((text) => text.textContent);
const viewBox = () => picture().getAttribute('viewBox')!.split(' ').map(Number);
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  onPoint.mockReset();
  onChoose.mockReset();
  // jsdom has neither.
  Element.prototype.setPointerCapture = vi.fn();
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});
afterEach(() => {
  cleanup(); // a page still loading would look for the globals after they have gone
  vi.unstubAllGlobals();
});

let resize: (width: number) => void = () => {};
class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resize = (width) =>
      callback([{ contentRect: { width } } as ResizeObserverEntry], this as ResizeObserver);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('SuburbMap', () => {
  it('draws each suburb with its medal, and says which cannot be played', () => {
    render(<Harness />);
    expect(shape('wide')).toHaveAttribute('data-medal', 'gold');
    expect(shape('narrow')).toHaveAttribute('data-medal', 'silver');
    expect(shape('bare')).toHaveAttribute('data-medal', 'none');
    expect(shape('bare')).not.toHaveClass('opacity-40');
    expect(shape('closed')).toHaveClass('opacity-40');
  });

  it('puts a letter on a medal suburb only where there is the room for it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    act(() => resize(1000)); // one unit is one pixel
    expect(letters()).toEqual(['G']);

    await user.click(button('Zoom in'));
    expect(letters()).toEqual(['G', 'S']);

    act(() => resize(300));
    expect(letters()).toEqual(['G']);
  });

  it('is one Tab stop, with its zoom buttons after it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    expect(picture()).toHaveFocus();
    expect(picture()).toHaveAccessibleDescription(
      'Press + and − to zoom. Once it is zoomed in, the arrow keys move it.',
    );
    await user.tab();
    expect(button('Zoom in')).toHaveFocus();
    expect(picture().querySelectorAll('[tabindex]')).toHaveLength(0);
  });

  it('says what is pointed at, and what is tapped', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.pointer({ target: shape('wide'), coords: { clientX: 10, clientY: 10 } });
    expect(onPoint).toHaveBeenLastCalledWith('wide');
    await user.unhover(shape('wide'));
    expect(onPoint).toHaveBeenLastCalledWith(null);

    await user.click(shape('bare'));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('bare');
    await user.click(picture()); // the sea
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it('takes no notice of a page that scrolls the map under a mouse at rest', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const at = { clientX: 40, clientY: 60 };

    await user.pointer({ target: document.body, coords: at });
    await user.pointer({ target: shape('wide'), coords: at });
    expect(onPoint).not.toHaveBeenCalled();

    await user.pointer({ target: shape('wide'), coords: { clientX: 41, clientY: 60 } });
    expect(onPoint).toHaveBeenCalledExactlyOnceWith('wide');
  });

  it('outlines the suburb that is shown', () => {
    render(<Harness shown="bare" />);
    expect(screen.getByTestId('suburb-outline')).toHaveAttribute('d', SUBURBS[2].d);
  });

  it('zooms with its buttons, as far as the limits', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(button('Zoom out')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Show the whole map')).toHaveAttribute('aria-disabled', 'true');

    await user.click(button('Zoom in'));
    expect(viewBox()).toEqual([250, 237.5, 500, 475]);
    await user.click(button('Zoom in'));
    await user.click(button('Zoom in'));
    expect(viewBox()[2]).toBe(125);
    expect(button('Zoom in')).toHaveAttribute('aria-disabled', 'true');
    await user.click(button('Zoom in'));
    expect(viewBox()[2]).toBe(125);
    expect(button('Zoom in')).toHaveFocus(); // still there for the next key

    await user.click(button('Zoom out'));
    expect(viewBox()[2]).toBe(250);
    await user.click(button('Show the whole map'));
    expect(viewBox()).toEqual([0, 0, 1000, 950]);
  });

  it('zooms and moves with the keys', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    picture().focus();

    await user.keyboard('+');
    expect(viewBox()).toEqual([250, 237.5, 500, 475]);
    await user.keyboard('{ArrowRight}');
    expect(viewBox()[0]).toBe(375);
    await user.keyboard('{ArrowUp}');
    expect(viewBox()[1]).toBe(118.75);
    await user.keyboard('-');
    expect(viewBox()).toEqual([0, 0, 1000, 950]);
  });

  it('leaves the arrow keys to the page while the whole map is in view', () => {
    render(<Harness />);
    expect(fireEvent.keyDown(picture(), { key: 'ArrowDown' })).toBe(true);
    fireEvent.click(button('Zoom in'));
    expect(fireEvent.keyDown(picture(), { key: 'ArrowDown' })).toBe(false);
    expect(fireEvent.keyDown(picture(), { key: '-', ctrlKey: true })).toBe(true); // the browser's own
  });

  it('drags once it is zoomed in, without choosing what the drag ends on', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    act(() => resize(1000));
    await user.click(button('Zoom in'));

    await user.pointer([
      { keys: '[MouseLeft>]', target: shape('bare'), coords: { clientX: 500, clientY: 500 } },
      { target: shape('bare'), coords: { clientX: 400, clientY: 540 } },
      { keys: '[/MouseLeft]', target: shape('bare'), coords: { clientX: 400, clientY: 540 } },
    ]);

    // A hundred pixels is fifty units at twice the size.
    expect(viewBox()).toEqual([300, 217.5, 500, 475]);
    expect(onChoose).not.toHaveBeenCalled();

    await user.click(shape('bare'));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('bare');
  });

  it('lets a finger scroll the page until there is somewhere to drag to', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(picture()).toHaveClass('touch-manipulation');
    await user.click(button('Zoom in'));
    expect(picture()).toHaveClass('touch-pinch-zoom');
  });
});
