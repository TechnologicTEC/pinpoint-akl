import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanoError, type PanoViewProps } from '../lib/types';
import { loadGoogleMaps } from './googleLoader';
import { GooglePano } from './GooglePano';
import { PanoView } from './index';

vi.mock('../app/config', () => ({
  config: { mapsProvider: 'google', googleMapsApiKey: 'test-key' },
}));
vi.mock('./googleLoader', () => ({ loadGoogleMaps: vi.fn() }));

const seed = { lat: -36.8485, lng: 174.7633 };
const resolved = { lat: -36.8491, lng: 174.7641 };

class FakePanorama {
  static instances: FakePanorama[] = [];
  private listeners = new Map<string, Set<() => void>>();
  private pov: google.maps.StreetViewPov = { heading: 0, pitch: 0 };
  setPano = vi.fn<(pano: string) => void>();
  setPov = vi.fn((pov: google.maps.StreetViewPov) => {
    this.pov = pov;
  });
  setZoom = vi.fn<(zoom: number) => void>();
  setOptions = vi.fn<(options: google.maps.StreetViewPanoramaOptions) => void>();

  constructor(
    public container: HTMLElement,
    public options: google.maps.StreetViewPanoramaOptions,
  ) {
    FakePanorama.instances.push(this);
  }

  getPov() {
    return this.pov;
  }

  addListener(name: string, listener: () => void) {
    const listeners = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, listeners.add(listener));
    return { remove: () => listeners.delete(listener) };
  }

  // What Google does when the player drags the view.
  turnTo(heading: number) {
    this.pov = { heading, pitch: 0 };
    this.listeners.get('pov_changed')?.forEach((listener) => listener());
  }
}

type PanoramaRequest = google.maps.StreetViewLocationRequest & google.maps.StreetViewPanoRequest;
const getPanorama = vi.fn<(request: PanoramaRequest) => Promise<unknown>>();
const clearInstanceListeners = vi.fn();

function found(pano: string, position = resolved) {
  return {
    data: { location: { pano, latLng: { lat: () => position.lat, lng: () => position.lng } } },
  };
}

// The Maps API rejects with an error whose code is the Street View status.
function failure(code: string) {
  return Object.assign(new Error(`STREETVIEW_GET_PANORAMA: ${code}`), { code });
}

function panorama() {
  expect(FakePanorama.instances).toHaveLength(1);
  return FakePanorama.instances[0];
}

function props(overrides: Partial<PanoViewProps> = {}): PanoViewProps {
  return { target: seed, movement: 'move', onReady: vi.fn(), onError: vi.fn(), ...overrides };
}

function errorsOf(onError: PanoViewProps['onError']) {
  return vi.mocked(onError!).mock.calls.map(([error]) => error);
}

beforeEach(() => {
  FakePanorama.instances = [];
  getPanorama.mockReset().mockImplementation(({ pano }) =>
    Promise.resolve(found(pano ?? 'resolved-pano')),
  );
  clearInstanceListeners.mockReset();
  vi.mocked(loadGoogleMaps).mockReset().mockResolvedValue();
  vi.stubGlobal('google', {
    maps: {
      StreetViewPanorama: FakePanorama,
      StreetViewService: class {
        getPanorama = getPanorama;
      },
      StreetViewSource: { DEFAULT: 'default', GOOGLE: 'google', OUTDOOR: 'outdoor' },
      StreetViewPreference: { BEST: 'best', NEAREST: 'nearest' },
      StreetViewStatus: { OK: 'OK', UNKNOWN_ERROR: 'UNKNOWN_ERROR', ZERO_RESULTS: 'ZERO_RESULTS' },
      event: { clearInstanceListeners },
    },
  });
});

afterEach(() => {
  cleanup(); // unmount while the stubbed google.maps still exists
  vi.unstubAllGlobals();
  delete window.gm_authFailure;
});

describe('GooglePano', () => {
  it('loads the Maps script with the configured key', async () => {
    const p = props();
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());
    expect(loadGoogleMaps).toHaveBeenCalledWith('test-key');
  });

  it('resolves a position target to the nearest official outdoor panorama within 250 m', async () => {
    const p = props({ heading: 120 });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(getPanorama).toHaveBeenCalledWith({
      location: seed,
      radius: 250,
      sources: ['google', 'outdoor'],
      preference: 'nearest',
    });
    expect(p.onReady).toHaveBeenCalledWith(resolved);
    expect(panorama().setPano).toHaveBeenCalledWith('resolved-pano');
    expect(panorama().setPov).toHaveBeenCalledWith({ heading: 120, pitch: 0 });
    expect(p.onError).not.toHaveBeenCalled();
  });

  it('shows a panorama-ID target without revealing its position', async () => {
    const p = props({ target: { panoId: 'abc' } });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    expect(getPanorama).toHaveBeenCalledWith({ pano: 'abc' });
    expect(panorama().setPano).toHaveBeenCalledWith('abc');
    expect(p.onReady).toHaveBeenCalledWith(null);
  });

  it('reports not_found when the lookup finds nothing', async () => {
    getPanorama.mockRejectedValue(failure('ZERO_RESULTS'));
    const p = props();
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledTimes(1));

    const [error] = errorsOf(p.onError);
    expect(error).toBeInstanceOf(PanoError);
    expect(error).toMatchObject({ kind: 'not_found' });
    expect(p.onReady).not.toHaveBeenCalled();
    expect(panorama().setPano).not.toHaveBeenCalled();
  });

  it('reports not_found for a dead panorama ID', async () => {
    getPanorama.mockRejectedValue(failure('ZERO_RESULTS'));
    const p = props({ target: { panoId: 'gone' } });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledTimes(1));

    expect(errorsOf(p.onError)[0]).toMatchObject({ kind: 'not_found' });
    expect(panorama().setPano).not.toHaveBeenCalled();
  });

  it('reports provider_down for any other lookup failure', async () => {
    getPanorama.mockRejectedValue(failure('UNKNOWN_ERROR'));
    const p = props();
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledTimes(1));

    const [error] = errorsOf(p.onError);
    expect(error).toBeInstanceOf(PanoError);
    expect(error).toMatchObject({ kind: 'provider_down' });
    expect(p.onReady).not.toHaveBeenCalled();
  });

  it('reports provider_down when the Maps script cannot load', async () => {
    vi.mocked(loadGoogleMaps).mockRejectedValue(new Error('offline'));
    const p = props();
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledTimes(1));

    expect(errorsOf(p.onError)[0]).toMatchObject({ kind: 'provider_down' });
    expect(FakePanorama.instances).toHaveLength(0);
  });

  it('reports provider_down when Google rejects the key, and restores the previous handler', async () => {
    const previous = vi.fn();
    window.gm_authFailure = previous;
    const p = props();
    const { unmount } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());

    window.gm_authFailure?.();
    const [error] = errorsOf(p.onError);
    expect(error).toBeInstanceOf(PanoError);
    expect(error).toMatchObject({ kind: 'provider_down' });

    unmount();
    expect(window.gm_authFailure).toBe(previous);
  });

  it('stays down once Google has rejected the key', async () => {
    let finishLookup: (response: unknown) => void = () => {};
    getPanorama.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    const p = props();
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(getPanorama).toHaveBeenCalledTimes(1));

    window.gm_authFailure?.();
    finishLookup(found('resolved-pano'));
    await Promise.resolve();
    expect(p.onError).toHaveBeenCalledTimes(1);

    rerender(<GooglePano {...p} target={{ panoId: 'abc' }} />);
    expect(p.onError).toHaveBeenCalledTimes(2);
    expect(errorsOf(p.onError)[1]).toMatchObject({ kind: 'provider_down' });
    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(p.onReady).not.toHaveBeenCalled();
    expect(panorama().setPano).not.toHaveBeenCalled();
  });

  it('reuses one panorama across targets', async () => {
    const p = props();
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    rerender(<GooglePano {...p} target={{ panoId: 'abc' }} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(2));

    expect(FakePanorama.instances).toHaveLength(1);
    expect(panorama().setPano.mock.calls).toEqual([['resolved-pano'], ['abc']]);
    expect(p.onReady).toHaveBeenLastCalledWith(null);
  });

  it('ignores a lookup that finishes after the target has changed', async () => {
    let finishFirst: (response: unknown) => void = () => {};
    getPanorama.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    );
    const p = props();
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(getPanorama).toHaveBeenCalledTimes(1));

    rerender(<GooglePano {...p} target={{ panoId: 'abc' }} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));
    finishFirst(found('late-pano'));
    await Promise.resolve();

    expect(p.onReady).toHaveBeenCalledTimes(1);
    expect(panorama().setPano.mock.calls).toEqual([['abc']]);
  });

  it('does not reload when a callback or the target object changes identity', async () => {
    const p = props();
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    const onHeadingChange = vi.fn();
    rerender(
      <GooglePano
        {...p}
        target={{ ...seed }}
        onReady={vi.fn()}
        onError={vi.fn()}
        onHeadingChange={onHeadingChange}
      />,
    );
    panorama().turnTo(45);

    expect(onHeadingChange).toHaveBeenCalledWith(45);
    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(FakePanorama.instances).toHaveLength(1);
  });

  it('reports the heading as the view turns', async () => {
    const p = props({ onHeadingChange: vi.fn() });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());

    panorama().turnTo(270);
    expect(p.onHeadingChange).toHaveBeenLastCalledWith(270);
    panorama().turnTo(-90);
    expect(p.onHeadingChange).toHaveBeenLastCalledWith(270);
  });

  it('returns to the starting panorama and heading when resetSignal changes', async () => {
    const p = props({ heading: 120, resetSignal: 0 });
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));
    const view = panorama();
    view.turnTo(10);
    view.setPano.mockClear();
    view.setPov.mockClear();

    rerender(<GooglePano {...p} resetSignal={1} />);

    expect(view.setPano).toHaveBeenCalledWith('resolved-pano');
    expect(view.setPov).toHaveBeenCalledWith({ heading: 120, pitch: 0 });
    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(p.onReady).toHaveBeenCalledTimes(1);
  });

  it('creates the panorama with the options for its movement and updates them in place', async () => {
    const p = props({ movement: 'nomove' });
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());
    expect(panorama().options).toMatchObject({ disableDefaultUI: true, clickToGo: false });

    rerender(<GooglePano {...p} movement="move" />);

    expect(panorama().setOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ clickToGo: true, linksControl: true }),
    );
    expect(getPanorama).toHaveBeenCalledTimes(1);
  });

  it('locks the view in nmpz', async () => {
    const p = props({ movement: 'nmpz' });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());

    expect(screen.getByTestId('pano-lock')).toBeInTheDocument();
    expect(panorama().container).toHaveAttribute('inert');
  });

  it('leaves the view free in move', async () => {
    const p = props({ movement: 'move' });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());

    expect(screen.queryByTestId('pano-lock')).not.toBeInTheDocument();
    expect(panorama().container).not.toHaveAttribute('inert');
  });

  it('removes its listeners on unmount', async () => {
    const p = props({ onHeadingChange: vi.fn() });
    const { unmount } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());
    const view = panorama();

    unmount();

    expect(clearInstanceListeners).toHaveBeenCalledWith(view);
  });
});

describe('PanoView with a Google key', () => {
  it('shows the Google panorama', async () => {
    const p = props();
    render(<PanoView {...p} />);

    expect(await screen.findByTestId('google-pano')).toBeInTheDocument();
    await waitFor(() => expect(p.onReady).toHaveBeenCalledWith(resolved));
    expect(screen.queryByTestId('mock-pano')).not.toBeInTheDocument();
  });
});
