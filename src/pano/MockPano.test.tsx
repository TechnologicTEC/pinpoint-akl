import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PanoError, type PanoTarget } from '../lib/types';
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
  it('reports a position target as the resolved position, once', () => {
    const { onReady, onError } = renderMock(position);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledWith(position);
    expect(onError).not.toHaveBeenCalled();
  });

  it('hides the position of a panorama-ID target', () => {
    const { onReady, onError } = renderMock({ panoId: 'abc' });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledWith(null);
    expect(onError).not.toHaveBeenCalled();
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
    expect(onReady).toHaveBeenLastCalledWith(next);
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
});

describe('PanoView without a Google key', () => {
  it('shows the mock panorama', () => {
    const onReady = vi.fn();
    render(<PanoView target={position} movement="move" onReady={onReady} />);
    expect(screen.getByTestId('mock-pano')).toBeInTheDocument();
    expect(onReady).toHaveBeenCalledWith(position);
  });
});
