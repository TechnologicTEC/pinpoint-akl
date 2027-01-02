import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanoViewProps } from '../lib/types';

const loadGoogleMaps = vi.hoisted(() => vi.fn<(apiKey: string) => Promise<void>>());
vi.mock('../app/config', () => ({
  config: { mapsProvider: 'google', googleMapsApiKey: 'test-key' },
}));
vi.mock('./googleLoader', () => ({ loadGoogleMaps }));

// A rejected key is remembered for the life of the page, so each test gets fresh modules.
let GooglePano: typeof import('./GooglePano').GooglePano;
let PanoView: typeof import('./index').PanoView;
let PanoError: typeof import('../lib/types').PanoError;

const seed = { lat: -36.8485, lng: 174.7633 };

class FakePanorama {
  static instances: FakePanorama[] = [];
  private listeners = new Map<string, Set<() => void>>();
  private pov: google.maps.StreetViewPov = { heading: 0, pitch: 0 };
  private pano = '';
  private zoom = 1;
  // As Google's does, it tells its listeners before it returns.
  setPano = vi.fn((pano: string) => {
    if (pano === this.pano) return;
    this.pano = pano;
    this.fire('pano_changed');
  });
  setPosition = vi.fn();
  setPov = vi.fn((pov: google.maps.StreetViewPov) => {
    this.pov = pov;
  });
  setZoom = vi.fn((zoom: number) => {
    this.zoom = zoom;
  });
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

  getPano() {
    return this.pano;
  }

  getZoom() {
    return this.zoom;
  }

  private fire(name: string) {
    this.listeners.get(name)?.forEach((listener) => listener());
  }

  addListener(name: string, listener: () => void) {
    const listeners = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, listeners.add(listener));
    return { remove: () => listeners.delete(listener) };
  }

  // What Google does when the player drags the view.
  turnTo(heading: number, pitch = 0) {
    this.pov = { heading, pitch };
    this.fire('pov_changed');
  }

  // What Google does when the player walks to another panorama.
  walkTo(pano: string) {
    this.pano = pano;
    this.fire('pano_changed');
  }
}

type PanoramaRequest = google.maps.StreetViewLocationRequest & google.maps.StreetViewPanoRequest;
const getPanorama = vi.fn<(request: PanoramaRequest) => Promise<unknown>>();
const clearInstanceListeners = vi.fn();

function found(pano: string) {
  const latLng = { lat: () => -36.8491, lng: () => 174.7641 };
  return { data: { location: { pano, latLng }, copyright: '© 2027 Google', links: [{}] } };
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

/** Presses a key on an element of Google's inside the panorama. True when Google sees it. */
function reachesGoogle(key: string): boolean {
  const child = document.createElement('div');
  const listener = vi.fn();
  child.addEventListener('keydown', listener);
  panorama().container.append(child);
  fireEvent.keyDown(child, { key });
  child.remove();
  return listener.mock.calls.length > 0;
}

beforeEach(async () => {
  vi.resetModules();
  ({ GooglePano } = await import('./GooglePano'));
  ({ PanoView } = await import('./index'));
  ({ PanoError } = await import('../lib/types'));
  FakePanorama.instances = [];
  getPanorama.mockReset().mockImplementation(({ pano }) =>
    Promise.resolve(found(pano ?? 'resolved-pano')),
  );
  clearInstanceListeners.mockReset();
  loadGoogleMaps.mockReset().mockResolvedValue();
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

  it('shows the panorama found near a position target, by its ID', async () => {
    const p = props({ heading: 120 });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    expect(getPanorama.mock.calls).toEqual([
      [{ location: seed, radius: 50, sources: ['google', 'outdoor'], preference: 'nearest' }],
    ]);
    expect(panorama().setPano.mock.calls).toEqual([['resolved-pano']]);
    expect(panorama().setPosition).not.toHaveBeenCalled();
    expect(panorama().setPov).toHaveBeenCalledWith({ heading: 120, pitch: 0 });
    expect(p.onError).not.toHaveBeenCalled();
  });

  it('shows a panorama-ID target', async () => {
    const p = props({ target: { panoId: 'abc' } });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    expect(getPanorama).toHaveBeenCalledWith({ pano: 'abc' });
    expect(panorama().setPano.mock.calls).toEqual([['abc']]);
    expect(panorama().setPosition).not.toHaveBeenCalled();
  });

  it.each<[string, PanoViewProps['target']]>([
    ['a position', seed],
    ['a panorama ID', { panoId: 'abc' }],
  ])('keeps the position to itself for %s target', async (_label, target) => {
    const p = props({ target });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());

    expect(vi.mocked(p.onReady!).mock.calls).toEqual([[]]);
  });

  it('reports not_found for a panorama that is not official', async () => {
    getPanorama.mockResolvedValue({ data: { ...found('sphere').data, copyright: '© A. Person' } });
    const p = props();
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledTimes(1));

    expect(errorsOf(p.onError)[0]).toMatchObject({ kind: 'not_found' });
    expect(panorama().setPano).not.toHaveBeenCalled();
    expect(p.onReady).not.toHaveBeenCalled();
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
    getPanorama.mockRejectedValue(failure('REQUEST_DENIED'));
    const p = props();
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledTimes(1));

    const [error] = errorsOf(p.onError);
    expect(error).toBeInstanceOf(PanoError);
    expect(error).toMatchObject({ kind: 'provider_down' });
    expect(p.onReady).not.toHaveBeenCalled();
  });

  it('reports provider_down when the Maps script cannot load', async () => {
    loadGoogleMaps.mockRejectedValue(new Error('offline'));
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

  it('remembers a rejected key on a later mount, without calling Google', async () => {
    const first = props();
    const { unmount } = render(<GooglePano {...first} />);
    await waitFor(() => expect(first.onReady).toHaveBeenCalled());
    window.gm_authFailure?.();
    unmount();

    const second = props({ target: { panoId: 'abc' } });
    const { rerender } = render(<GooglePano {...second} />);
    await waitFor(() => expect(second.onError).toHaveBeenCalledTimes(1));
    rerender(<GooglePano {...second} target={{ panoId: 'def' }} />);

    expect(errorsOf(second.onError)).toMatchObject([
      { kind: 'provider_down' },
      { kind: 'provider_down' },
    ]);
    expect(second.onReady).not.toHaveBeenCalled();
    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(FakePanorama.instances).toHaveLength(1);
  });

  it('reuses one panorama across targets', async () => {
    const p = props();
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    rerender(<GooglePano {...p} target={{ panoId: 'abc' }} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(2));

    expect(FakePanorama.instances).toHaveLength(1);
    expect(panorama().setPano.mock.calls).toEqual([['resolved-pano'], ['abc']]);
  });

  it('creates one panorama and reports once under StrictMode', async () => {
    const p = props();
    render(
      <StrictMode>
        <GooglePano {...p} />
      </StrictMode>,
    );
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());

    expect(FakePanorama.instances).toHaveLength(1);
    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(p.onReady).toHaveBeenCalledTimes(1);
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

  it('only turns the view when the heading alone changes', async () => {
    const p = props({ heading: 120, resetSignal: 0 });
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));
    const view = panorama();
    view.setPano.mockClear();
    view.setPov.mockClear();

    rerender(<GooglePano {...p} heading={200} />);

    expect(view.setPov.mock.calls).toEqual([[{ heading: 200, pitch: 0 }]]);
    expect(view.setPano).not.toHaveBeenCalled();
    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(p.onReady).toHaveBeenCalledTimes(1);

    rerender(<GooglePano {...p} heading={200} resetSignal={1} />);
    expect(view.setPov).toHaveBeenLastCalledWith({ heading: 200, pitch: 0 });
  });

  it('starts at the latest heading when it changes during the lookup', async () => {
    let finishLookup: (response: unknown) => void = () => {};
    getPanorama.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishLookup = resolve;
        }),
    );
    const p = props({ heading: 120 });
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(getPanorama).toHaveBeenCalledTimes(1));

    rerender(<GooglePano {...p} heading={200} />);
    finishLookup(found('resolved-pano'));
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));

    expect(getPanorama).toHaveBeenCalledTimes(1);
    expect(panorama().setPov.mock.calls).toEqual([[{ heading: 200, pitch: 0 }]]);
  });

  it('faces north and keeps the pitch when northSignal changes', async () => {
    const p = props({ heading: 120, northSignal: 0 });
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));
    const view = panorama();
    view.turnTo(75, 20);
    view.setPano.mockClear();
    view.setPov.mockClear();

    rerender(<GooglePano {...p} northSignal={1} />);

    expect(view.setPov.mock.calls).toEqual([[{ heading: 0, pitch: 20 }]]);
    expect(view.setPano).not.toHaveBeenCalled();
    expect(getPanorama).toHaveBeenCalledTimes(1);
  });

  it('keeps the keys that walk from Google in nomove, and follows the movement', async () => {
    const walking = ['ArrowUp', 'ArrowDown', 'w', 'W', 's', 'S'];
    const turning = ['ArrowLeft', 'ArrowRight', 'a', 'd'];
    const p = props({ movement: 'nomove' });
    const { rerender } = render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());
    expect(walking.filter(reachesGoogle)).toEqual([]);
    expect(turning.filter(reachesGoogle)).toEqual(turning);

    rerender(<GooglePano {...p} movement="nmpz" />);
    expect([...walking, ...turning].filter(reachesGoogle)).toEqual([]);

    rerender(<GooglePano {...p} movement="move" />);
    expect([...walking, ...turning].every(reachesGoogle)).toBe(true);
  });

  it('leaves browser shortcuts alone when it swallows a key', async () => {
    const p = props({ movement: 'nomove' });
    render(<GooglePano {...p} />);
    await waitFor(() => expect(p.onReady).toHaveBeenCalled());
    const { container } = panorama();

    // fireEvent returns false when the default action was prevented.
    expect(fireEvent.keyDown(container, { key: 's', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(container, { key: 'ArrowDown' })).toBe(false);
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

  describe('the trail', () => {
    /** Shows the street, with the signals at 0, and gives back how to change them. */
    async function onTheStreet(overrides: Partial<PanoViewProps> = {}) {
      const p = props({
        heading: 120,
        resetSignal: 0,
        undoSignal: 0,
        markSignal: 0,
        onTrailChange: vi.fn(),
        ...overrides,
      });
      const { rerender } = render(<GooglePano {...p} />);
      await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));
      const view = panorama();
      view.setPano.mockClear();
      const update = (next: Partial<PanoViewProps>) => {
        Object.assign(p, next);
        rerender(<GooglePano {...p} />);
      };
      return { p, view, update };
    }

    const lastTrail = (p: PanoViewProps) => vi.mocked(p.onTrailChange!).mock.lastCall?.[0];

    it('undoSignal shows the previous panorama with its heading and pitch and does not record that as a move', async () => {
      const { p, view, update } = await onTheStreet();
      expect(p.onTrailChange).not.toHaveBeenCalled(); // showing the street is not a move
      view.turnTo(30, 10);
      view.setZoom(2);
      view.walkTo('second');
      view.turnTo(200);
      view.walkTo('third');
      expect(lastTrail(p)).toEqual({ canUndo: true, marked: false });

      update({ undoSignal: 1 });
      expect(view.setPano).toHaveBeenLastCalledWith('second');
      expect(view.getPov()).toEqual({ heading: 200, pitch: 0 });
      expect(lastTrail(p)).toEqual({ canUndo: true, marked: false });

      update({ undoSignal: 2 });
      expect(view.setPano).toHaveBeenLastCalledWith('resolved-pano');
      expect(view.getPov()).toEqual({ heading: 30, pitch: 10 });
      expect(view.getZoom()).toBe(2);
      expect(lastTrail(p)).toEqual({ canUndo: false, marked: false });

      update({ undoSignal: 3 });
      expect(view.setPano).toHaveBeenCalledTimes(2);
    });

    it('takes back the way to the start as a move', async () => {
      const { view, update } = await onTheStreet();
      view.walkTo('second');
      view.turnTo(75);
      update({ resetSignal: 1 });
      expect(view.getPano()).toBe('resolved-pano');

      update({ undoSignal: 1 });
      expect(view.getPano()).toBe('second');
      expect(view.getPov()).toEqual({ heading: 75, pitch: 0 });
    });

    it('markSignal marks the spot, and then goes back to it and lifts the mark', async () => {
      const { p, view, update } = await onTheStreet();
      view.walkTo('second');
      view.turnTo(75, 5);
      update({ markSignal: 1 });
      expect(lastTrail(p)).toEqual({ canUndo: true, marked: true });
      expect(view.setPano).not.toHaveBeenCalled();
      view.walkTo('third');

      update({ markSignal: 2 });
      expect(view.getPano()).toBe('second');
      expect(view.getPov()).toEqual({ heading: 75, pitch: 5 });
      expect(lastTrail(p)).toEqual({ canUndo: true, marked: false });

      update({ undoSignal: 1 });
      expect(view.getPano()).toBe('third');
    });

    it.each(['nomove', 'nmpz'] as const)('in %s neither signal does anything', async (movement) => {
      const { p, view, update } = await onTheStreet({ movement });
      view.setPov.mockClear();

      update({ undoSignal: 1, markSignal: 1 });
      update({ undoSignal: 2, markSignal: 2 });

      expect(view.setPano).not.toHaveBeenCalled();
      expect(view.setPov).not.toHaveBeenCalled();
      expect(p.onTrailChange).not.toHaveBeenCalled();
    });

    it('starts again with a new street, whose lookup is not a move', async () => {
      const { p, view, update } = await onTheStreet();
      view.walkTo('second');
      update({ markSignal: 1 });

      update({ target: { panoId: 'abc' }, resetSignal: 1 });
      expect(lastTrail(p)).toEqual({ canUndo: false, marked: false });
      await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(2));
      update({ undoSignal: 1 });

      expect(view.getPano()).toBe('abc');
      expect(lastTrail(p)).toEqual({ canUndo: false, marked: false });
    });

    it('starts again when a new round opens on the street already showing', async () => {
      const { p, view, update } = await onTheStreet();
      view.walkTo('second');
      update({ markSignal: 1 });

      update({ target: { ...seed }, resetSignal: 1 });

      expect(view.getPano()).toBe('resolved-pano');
      expect(lastTrail(p)).toEqual({ canUndo: false, marked: false });
    });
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
    await waitFor(() => expect(p.onReady).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('mock-pano')).not.toBeInTheDocument();
  });
});
