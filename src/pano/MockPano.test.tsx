import { StrictMode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PanoError, type PanoTarget, type PanoViewProps } from '../lib/types';
import { PanoView } from './index';
import { MockPano } from './MockPano';

vi.mock('../app/config', () => ({ config: { mapsProvider: 'mock', googleMapsApiKey: null } }));

const position = { lat: -36.8485, lng: 174.7633 };

function renderMock(target: PanoTarget) {
  const onReady = vi.fn();
  const onError = vi.fn();
  const view = render(
    <MockPano target={target} movement="move" onReady={onReady} onError={onError} />,
  );
  return { onReady, onError, ...view };
}

describe('MockPano', () => {
  it.each<[string, PanoTarget]>([
    ['a position', position],
    ['a panorama ID', { panoId: 'abc' }],
  ])('reports %s target ready once, with no argument', (_label, target) => {
    const { onReady, onError } = renderMock(target);
    expect(onReady.mock.calls).toEqual([[]]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports once per target under StrictMode', () => {
    const onReady = vi.fn();
    const onError = vi.fn();
    const mock = (target: PanoTarget) => (
      <StrictMode>
        <MockPano target={target} movement="move" onReady={onReady} onError={onError} />
      </StrictMode>
    );
    const { rerender } = render(mock(position));
    expect(onReady).toHaveBeenCalledTimes(1);

    rerender(mock({ panoId: 'bad-1' }));
    expect(onError).toHaveBeenCalledTimes(1);

    rerender(mock(position));
    expect(onReady).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports a panorama ID starting with "bad" as not found', () => {
    const { onReady, onError } = renderMock({ panoId: 'bad-1' });
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(PanoError);
    expect(error).toMatchObject({ kind: 'not_found' });
    expect(onReady).not.toHaveBeenCalled();
  });

  it('reports a panorama ID starting with "down" as a provider failure', () => {
    const { onReady, onError } = renderMock({ panoId: 'down-1' });
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(PanoError);
    expect(error).toMatchObject({ kind: 'provider_down' });
    expect(onReady).not.toHaveBeenCalled();
  });

  it('reports again when the target changes', () => {
    const { onReady, rerender } = renderMock(position);
    const next = { lat: -36.9, lng: 174.8 };
    rerender(<MockPano target={next} movement="move" onReady={onReady} />);
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('does not report again when only the callback or the target object identity changes', () => {
    const { onReady, rerender } = renderMock(position);
    const nextOnReady = vi.fn();
    rerender(<MockPano target={{ ...position }} movement="move" onReady={nextOnReady} />);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(nextOnReady).not.toHaveBeenCalled();
  });

  it('exposes the target on its root', () => {
    renderMock({ panoId: 'abc' });
    expect(screen.getByTestId('mock-pano')).toHaveAttribute(
      'data-target',
      JSON.stringify({ panoId: 'abc' }),
    );
  });

  it('exposes the two signals on its root, 0 when absent', () => {
    const { rerender } = render(<MockPano target={position} movement="move" />);
    const root = screen.getByTestId('mock-pano');
    expect(root).toHaveAttribute('data-reset-signal', '0');
    expect(root).toHaveAttribute('data-north-signal', '0');

    rerender(<MockPano target={position} movement="move" resetSignal={2} northSignal={3} />);
    expect(root).toHaveAttribute('data-reset-signal', '2');
    expect(root).toHaveAttribute('data-north-signal', '3');
  });
});

describe('MockPano: walking', () => {
  function walker(overrides: Partial<PanoViewProps> = {}) {
    const onTrailChange = vi.fn<NonNullable<PanoViewProps['onTrailChange']>>();
    let props: PanoViewProps = { target: position, movement: 'move', onTrailChange, ...overrides };
    const { rerender } = render(<MockPano {...props} />);
    return {
      walk: () => fireEvent.click(screen.getByTestId('mock-walk')),
      update: (next: Partial<PanoViewProps>) => {
        props = { ...props, ...next };
        rerender(<MockPano {...props} />);
      },
      step: () => screen.getByTestId('mock-pano').getAttribute('data-step'),
      trail: () => onTrailChange.mock.lastCall?.[0],
    };
  }

  it('walks on, steps back, and returns to the start and to a mark', () => {
    const { walk, update, step, trail } = walker();
    expect(step()).toBe('0');
    expect(screen.getByTestId('mock-walk')).toHaveAccessibleName('Walk on');
    walk();
    update({ markSignal: 1 });
    walk();
    expect(step()).toBe('2');
    expect(trail()).toEqual({ canUndo: true, marked: true });

    update({ undoSignal: 1 });
    expect(step()).toBe('1');
    walk();
    update({ resetSignal: 1 });
    expect(step()).toBe('0');
    update({ undoSignal: 2 });
    expect(step()).toBe('2');
    update({ markSignal: 2 });
    expect(step()).toBe('1');
    expect(trail()).toEqual({ canUndo: true, marked: false });
  });

  it.each<[string, PanoTarget]>([
    ['another street', { panoId: 'abc' }],
    ['a new round on the same street', { ...position }],
  ])('starts again on %s', (_label, target) => {
    const { walk, update, step, trail } = walker();
    walk();
    update({ target, resetSignal: 1 });
    expect(step()).toBe('0');
    expect(trail()).toEqual({ canUndo: false, marked: false });
  });

  it.each(['nomove', 'nmpz'] as const)('stays put in %s', (movement) => {
    const { update, step, trail } = walker({ movement });
    expect(screen.queryByTestId('mock-walk')).not.toBeInTheDocument();
    update({ undoSignal: 1, markSignal: 1 });
    expect(step()).toBe('0');
    expect(trail()).toBeUndefined();
  });
});

describe('PanoView without a Google key', () => {
  it('shows the mock panorama', () => {
    const onReady = vi.fn();
    render(<PanoView target={position} movement="move" onReady={onReady} />);
    expect(screen.getByTestId('mock-pano')).toBeInTheDocument();
    expect(onReady.mock.calls).toEqual([[]]);
  });
});
