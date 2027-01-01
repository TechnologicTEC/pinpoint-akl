import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bounds, GuessMapProps, LatLng, ResultMapProps } from '../lib/types';
import { loadGoogleMaps } from '../pano/googleLoader';
import { isKeyRejected } from '../pano/lookup';
import { GoogleGuessMap, GoogleResultMap } from './GoogleMap';
import { GuessMap, ResultMap } from './index';

vi.mock('../app/config', () => ({
  config: { mapsProvider: 'google', googleMapsApiKey: 'test-key' },
}));
vi.mock('../pano/googleLoader', () => ({ loadGoogleMaps: vi.fn() }));
vi.mock('../pano/lookup', () => ({ isKeyRejected: vi.fn() }));

const bounds = { south: -37, west: 174, north: -36, east: 175 };
const padded = { south: -37.25, west: 173.75, north: -35.75, east: 175.25 };
const spot = { lat: -36.8485, lng: 174.7633 };

type FakeLatLng = { lat(): number; lng(): number };
type ClickListener = (event: { latLng: FakeLatLng | null }) => void;

// Google hands positions back as objects with methods, not as plain numbers.
function latLngOf({ lat, lng }: LatLng): FakeLatLng {
  return { lat: () => lat, lng: () => lng };
}

class FakeMap {
  static instances: FakeMap[] = [];
  private listeners = new Set<ClickListener>();
  private centre: FakeLatLng | undefined;
  fitBounds = vi.fn<(frame: google.maps.LatLngBoundsLiteral, padding?: number) => void>();
  setOptions = vi.fn<(options: google.maps.MapOptions) => void>();
  setCenter = vi.fn((centre: FakeLatLng) => {
    this.centre = centre;
  });

  constructor(
    public container: HTMLElement,
    public options: google.maps.MapOptions,
  ) {
    FakeMap.instances.push(this);
  }

  getCenter() {
    return this.centre;
  }

  addListener(name: string, listener: ClickListener) {
    if (name === 'click') this.listeners.add(listener);
    return { remove: () => this.listeners.delete(listener) };
  }

  // What Google does when the player clicks or taps the map.
  click(position: LatLng | null) {
    const latLng = position && latLngOf(position);
    this.listeners.forEach((listener) => listener({ latLng }));
  }

  // What the player does by dragging the map.
  panTo(centre: LatLng) {
    this.centre = latLngOf(centre);
  }

  // Every option the map has been given, the later ones winning.
  currentOptions(): google.maps.MapOptions {
    const later = this.setOptions.mock.calls.map(([options]) => options);
    return Object.assign({}, this.options, ...later);
  }
}

class FakeMarker {
  static instances: FakeMarker[] = [];
  map: FakeMap | null;
  position: LatLng | null;
  setMap = vi.fn((map: FakeMap | null) => {
    this.map = map;
  });
  setPosition = vi.fn((position: LatLng | null) => {
    this.position = position;
  });

  constructor(public options: google.maps.MarkerOptions) {
    this.map = (options.map as FakeMap | null | undefined) ?? null;
    this.position = (options.position as LatLng | null | undefined) ?? null;
    FakeMarker.instances.push(this);
  }
}

class FakePolyline {
  static instances: FakePolyline[] = [];
  map: FakeMap | null;
  setMap = vi.fn((map: FakeMap | null) => {
    this.map = map;
  });

  constructor(public options: google.maps.PolylineOptions) {
    this.map = (options.map as FakeMap | null | undefined) ?? null;
    FakePolyline.instances.push(this);
  }
}

class FakePolygon {
  static instances: FakePolygon[] = [];
  map: FakeMap | null;
  setMap = vi.fn((map: FakeMap | null) => {
    this.map = map;
  });

  constructor(public options: google.maps.PolygonOptions) {
    this.map = (options.map as FakeMap | null | undefined) ?? null;
    FakePolygon.instances.push(this);
  }
}

class FakePoint {
  constructor(
    public x: number,
    public y: number,
  ) {}
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observe = vi.fn<(target: Element) => void>();
  disconnect = vi.fn<() => void>();

  constructor(private callback: () => void) {
    FakeResizeObserver.instances.push(this);
  }

  fire() {
    this.callback();
  }
}

const clearInstanceListeners = vi.fn();
const trigger = vi.fn();

// jsdom lays nothing out, so every element reports this size.
let size = { width: 320, height: 200 };
function resizeTo(width: number, height: number) {
  size = { width, height };
  FakeResizeObserver.instances.forEach((observer) => observer.fire());
}

function map() {
  expect(FakeMap.instances).toHaveLength(1);
  return FakeMap.instances[0];
}

function placeButton() {
  return screen.getByRole('button', { name: 'Place pin at map centre' });
}

function shownMarkers() {
  return FakeMarker.instances.filter((marker) => marker.map !== null);
}

function shownLines() {
  return FakePolyline.instances.filter((line) => line.map !== null);
}

function shownAreas() {
  return FakePolygon.instances.filter((area) => area.map !== null);
}

function guessProps(overrides: Partial<GuessMapProps> = {}): GuessMapProps {
  return { bounds, guess: null, onGuessChange: vi.fn(), ...overrides };
}

async function renderGuessMap(overrides: Partial<GuessMapProps> = {}) {
  const props = guessProps(overrides);
  const view = render(<GoogleGuessMap {...props} />);
  await waitFor(() => expect(FakeMap.instances).toHaveLength(1));
  return { props, ...view };
}

async function renderResultMap(
  rounds: ResultMapProps['rounds'],
  areas?: ResultMapProps['areas'],
) {
  const view = render(<GoogleResultMap bounds={bounds} rounds={rounds} areas={areas} />);
  await waitFor(() => expect(FakeMap.instances).toHaveLength(1));
  return view;
}

beforeEach(() => {
  FakeMap.instances = [];
  FakeMarker.instances = [];
  FakePolyline.instances = [];
  FakePolygon.instances = [];
  FakeResizeObserver.instances = [];
  clearInstanceListeners.mockReset();
  trigger.mockReset();
  size = { width: 320, height: 200 };
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height);
  vi.mocked(loadGoogleMaps).mockReset().mockResolvedValue();
  vi.mocked(isKeyRejected).mockReset().mockReturnValue(false);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('google', {
    maps: {
      Map: FakeMap,
      Marker: FakeMarker,
      Polyline: FakePolyline,
      Polygon: FakePolygon,
      Point: FakePoint,
      event: { clearInstanceListeners, trigger },
    },
  });
});

afterEach(() => {
  cleanup(); // unmount while the stubbed google.maps still exists
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GoogleGuessMap', () => {
  it('loads the Maps script with the configured key', async () => {
    await renderGuessMap();
    expect(loadGoogleMaps).toHaveBeenCalledWith('test-key');
  });

  it('is a plain road map with a zoom control and nothing else', async () => {
    await renderGuessMap();
    expect(map().options).toMatchObject({
      mapTypeId: 'roadmap',
      disableDefaultUI: true,
      zoomControl: true,
      clickableIcons: false,
      gestureHandling: 'greedy',
    });
    expect(map().currentOptions().draggableCursor).toBe('crosshair');
  });

  it('never offers Street View or a way to change the map type', async () => {
    const { rerender, props } = await renderGuessMap();
    rerender(<GoogleGuessMap {...props} guess={spot} disabled />);
    rerender(<GoogleGuessMap {...props} bounds={{ ...bounds, east: 176 }} />);

    const options = map().currentOptions();
    expect(options.disableDefaultUI).toBe(true);
    expect(options.streetViewControl).toBe(false);
    expect(options.streetView).toBeUndefined();
    for (const control of ['mapTypeControl', 'fullscreenControl', 'rotateControl'] as const) {
      expect(options[control]).toBeFalsy();
    }
  });

  it('fits the bounds and restricts panning to the bounds padded by 25%', async () => {
    await renderGuessMap();
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
    expect(map().fitBounds.mock.calls[0][0]).toEqual(bounds);
    expect(map().currentOptions().restriction).toEqual({ latLngBounds: padded });
  });

  it('reports a click as the new guess', async () => {
    const { props } = await renderGuessMap();
    map().click(spot);
    expect(props.onGuessChange).toHaveBeenCalledTimes(1);
    expect(props.onGuessChange).toHaveBeenCalledWith(spot);
  });

  it('ignores a click that has no position', async () => {
    const { props } = await renderGuessMap();
    map().click(null);
    expect(props.onGuessChange).not.toHaveBeenCalled();
  });

  it('ignores clicks and drops the crosshair when disabled', async () => {
    const { props, rerender } = await renderGuessMap({ disabled: true });
    map().click(spot);
    expect(props.onGuessChange).not.toHaveBeenCalled();
    expect(map().currentOptions().draggableCursor).toBeNull();

    rerender(<GoogleGuessMap {...props} disabled={false} />);
    map().click(spot);
    expect(props.onGuessChange).toHaveBeenCalledTimes(1);
    expect(map().currentOptions().draggableCursor).toBe('crosshair');
  });

  it('places the pin at the centre of the map from a button', async () => {
    const { props } = await renderGuessMap();
    map().panTo(spot);
    fireEvent.click(placeButton());

    expect(props.onGuessChange).toHaveBeenCalledTimes(1);
    expect(props.onGuessChange).toHaveBeenCalledWith(spot);
  });

  it('places the pin with the keyboard alone', async () => {
    const user = userEvent.setup();
    const { props } = await renderGuessMap();
    map().panTo(spot);

    await user.tab();
    expect(placeButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(props.onGuessChange).toHaveBeenCalledTimes(1);
    expect(props.onGuessChange).toHaveBeenLastCalledWith(spot);

    const moved = { lat: -36.9, lng: 174.8 };
    map().panTo(moved);
    await user.keyboard(' ');
    expect(props.onGuessChange).toHaveBeenCalledTimes(2);
    expect(props.onGuessChange).toHaveBeenLastCalledWith(moved);
  });

  it('puts the button ahead of the map in the tab order', async () => {
    await renderGuessMap();
    const following = placeButton().compareDocumentPosition(map().container);
    expect(following & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Google owns the element it draws into, so the button stays outside it.
    expect(map().container).not.toContainElement(placeButton());
  });

  it('keeps the button in the tab order but places nothing when disabled', async () => {
    const user = userEvent.setup();
    const { props, rerender } = await renderGuessMap({ disabled: true });
    map().panTo(spot);

    await user.tab();
    expect(placeButton()).toHaveFocus();
    expect(placeButton()).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(props.onGuessChange).not.toHaveBeenCalled();

    rerender(<GoogleGuessMap {...props} disabled={false} />);
    expect(placeButton()).toHaveFocus();
    expect(placeButton()).toHaveAttribute('aria-disabled', 'false');
    await user.keyboard('{Enter}');
    expect(props.onGuessChange).toHaveBeenCalledWith(spot);
  });

  it('places nothing from the button while the map has no centre', async () => {
    const { props } = await renderGuessMap();
    expect(map().getCenter()).toBeUndefined();
    fireEvent.click(placeButton());
    expect(props.onGuessChange).not.toHaveBeenCalled();
  });

  it('shows no marker before a guess', async () => {
    await renderGuessMap();
    expect(shownMarkers()).toHaveLength(0);
  });

  it('shows one marker at the guess and moves it with the guess', async () => {
    const { props, rerender } = await renderGuessMap({ guess: spot });
    expect(shownMarkers()).toHaveLength(1);
    expect(shownMarkers()[0].position).toEqual(spot);
    expect(shownMarkers()[0].map).toBe(map());

    const moved = { lat: -36.9, lng: 174.8 };
    rerender(<GoogleGuessMap {...props} guess={moved} />);
    expect(FakeMarker.instances).toHaveLength(1);
    expect(shownMarkers()[0].position).toEqual(moved);

    rerender(<GoogleGuessMap {...props} guess={null} />);
    expect(shownMarkers()).toHaveLength(0);
  });

  it('draws the marker as a symbol that lets clicks through to the map', async () => {
    await renderGuessMap({ guess: spot });
    const { icon, clickable } = FakeMarker.instances[0].options;
    expect(icon).toMatchObject({ path: expect.any(String), fillOpacity: 1 });
    expect(clickable).toBe(false);
  });

  it('keeps its view when the guess changes', async () => {
    const { props, rerender } = await renderGuessMap();
    rerender(<GoogleGuessMap {...props} guess={spot} />);
    rerender(<GoogleGuessMap {...props} guess={{ lat: -36.9, lng: 174.8 }} />);

    expect(map().fitBounds).toHaveBeenCalledTimes(1);
    expect(map().setCenter).not.toHaveBeenCalled();
  });

  it('does not rebuild or re-fit when a callback or the bounds change identity', async () => {
    const { props, rerender } = await renderGuessMap();
    const onGuessChange = vi.fn();
    rerender(<GoogleGuessMap {...props} bounds={{ ...bounds }} onGuessChange={onGuessChange} />);
    map().click(spot);
    const centre = { lat: -36.7, lng: 174.6 };
    map().panTo(centre);
    fireEvent.click(placeButton());

    expect(onGuessChange.mock.calls).toEqual([[spot], [centre]]);
    expect(props.onGuessChange).not.toHaveBeenCalled();
    expect(FakeMap.instances).toHaveLength(1);
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
  });

  it('re-fits and moves the restriction when the bounds change', async () => {
    const { props, rerender } = await renderGuessMap({ guess: spot });
    const west = { south: -37, west: 174.4, north: -36.8, east: 174.6 };
    rerender(<GoogleGuessMap {...props} bounds={west} />);

    expect(FakeMap.instances).toHaveLength(1);
    expect(map().fitBounds).toHaveBeenCalledTimes(2);
    expect(map().fitBounds.mock.calls[1][0]).toEqual(west);
    const restricted = map().currentOptions().restriction?.latLngBounds as Bounds;
    expect(restricted.south).toBeCloseTo(-37.05);
    expect(restricted.west).toBeCloseTo(174.35);
    expect(restricted.north).toBeCloseTo(-36.75);
    expect(restricted.east).toBeCloseTo(174.65);
    // The restriction moves first, or the old one would hold the new fit back.
    expect(map().setOptions.mock.invocationCallOrder.at(-1)).toBeLessThan(
      map().fitBounds.mock.invocationCallOrder[1],
    );
  });

  it('keeps its centre when the container is resized', async () => {
    await renderGuessMap();
    map().panTo({ lat: -36.7, lng: 174.6 });
    const centre = map().getCenter();
    resizeTo(640, 480);

    expect(trigger).toHaveBeenCalledWith(map(), 'resize');
    expect(map().setCenter).toHaveBeenCalledWith(centre);
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
  });

  it('fits again once a container that had no size is given one', async () => {
    size = { width: 0, height: 0 };
    await renderGuessMap();
    resizeTo(0, 0);
    expect(map().fitBounds).toHaveBeenCalledTimes(1);

    resizeTo(320, 200);
    expect(map().fitBounds).toHaveBeenCalledTimes(2);
    expect(map().fitBounds.mock.calls[1][0]).toEqual(bounds);

    resizeTo(640, 480);
    expect(map().fitBounds).toHaveBeenCalledTimes(2);
  });

  it('shows a message and builds no map when the Maps script cannot load', async () => {
    vi.mocked(loadGoogleMaps).mockRejectedValue(new Error('offline'));
    render(<GoogleGuessMap {...guessProps()} />);

    expect(await screen.findByRole('status')).toHaveTextContent('The map could not load.');
    expect(FakeMap.instances).toHaveLength(0);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('cleans up on unmount', async () => {
    const { props, unmount } = await renderGuessMap({ guess: spot });
    const built = map();
    unmount();

    expect(clearInstanceListeners).toHaveBeenCalledWith(built);
    expect(FakeResizeObserver.instances[0].disconnect).toHaveBeenCalled();
    expect(shownMarkers()).toHaveLength(0);
    built.click(spot);
    expect(props.onGuessChange).not.toHaveBeenCalled();
  });
});

describe('GoogleResultMap', () => {
  const first = { actual: { lat: -36.85, lng: 174.76 }, guess: { lat: -36.9, lng: 174.7 } };
  const second = { actual: { lat: -36.6, lng: 174.9 }, guess: null, label: '2' };
  const third = {
    actual: { lat: -36.95, lng: 174.5 },
    guess: { lat: -36.7, lng: 174.65 },
    label: '3',
    color: '#2b7a78',
  };

  it('is a plain road map that never offers Street View', async () => {
    await renderResultMap([first]);
    const options = map().currentOptions();
    expect(options).toMatchObject({
      mapTypeId: 'roadmap',
      disableDefaultUI: true,
      zoomControl: true,
      streetViewControl: false,
      clickableIcons: false,
    });
    expect(options.gestureHandling).toBeUndefined(); // Google's default, which lets a page scroll
    expect(screen.queryByRole('button')).not.toBeInTheDocument(); // nothing to place here
    for (const control of ['mapTypeControl', 'fullscreenControl', 'rotateControl'] as const) {
      expect(options[control]).toBeFalsy();
    }
  });

  it('draws the answer, the guess and a line between them for each round', async () => {
    await renderResultMap([first, third]);

    expect(shownMarkers().map((marker) => marker.position)).toEqual([
      first.actual,
      first.guess,
      third.actual,
      third.guess,
    ]);
    expect(shownLines().map((line) => line.options.path)).toEqual([
      [first.guess, first.actual],
      [third.guess, third.actual],
    ]);
    shownMarkers().forEach((marker) => expect(marker.map).toBe(map()));
    shownLines().forEach((line) => expect(line.map).toBe(map()));
  });

  it('draws the answer and the guess in different styles', async () => {
    await renderResultMap([first]);
    const icons = shownMarkers().map((marker) => marker.options.icon as google.maps.Symbol);
    const [answer, guess] = icons;

    expect(answer.path).not.toEqual(guess.path);
    expect(answer.fillColor).not.toEqual(guess.fillColor);
  });

  it('draws only the answer for a round with no guess', async () => {
    await renderResultMap([second]);

    expect(shownMarkers()).toHaveLength(1);
    expect(shownMarkers()[0].position).toEqual(second.actual);
    expect(shownMarkers()[0].options.label).toMatchObject({ text: '2' });
    expect(shownLines()).toHaveLength(0);
  });

  it("uses the round's label and colour for the guess and the line", async () => {
    await renderResultMap([third]);
    const [answer, guess] = shownMarkers();

    expect(guess.options.label).toMatchObject({ text: '3' });
    expect(guess.options.icon).toMatchObject({ fillColor: '#2b7a78' });
    expect(shownLines()[0].options.strokeColor).toBe('#2b7a78');
    expect(answer.options.label).toBeUndefined();
    expect(answer.options.icon).not.toMatchObject({ fillColor: '#2b7a78' });
  });

  it('fits every answer and guess', async () => {
    await renderResultMap([first, second, third]);

    expect(map().fitBounds).toHaveBeenCalledTimes(1);
    const [frame, padding] = map().fitBounds.mock.calls[0];
    expect(frame).toEqual({ south: -36.95, west: 174.5, north: -36.6, east: 174.9 });
    expect(padding).toBeGreaterThan(0);
  });

  it('frames a lone answer with the whole map', async () => {
    await renderResultMap([second]);
    expect(map().fitBounds.mock.calls[0][0]).toEqual(bounds);
  });

  it('fits the map bounds when there is nothing to draw', async () => {
    await renderResultMap([]);
    expect(map().fitBounds.mock.calls[0][0]).toEqual(bounds);
    expect(shownMarkers()).toHaveLength(0);
  });

  it('does not redraw when the rounds are rebuilt with the same content', async () => {
    const { rerender } = await renderResultMap([first, third]);
    rerender(<GoogleResultMap bounds={{ ...bounds }} rounds={[{ ...first }, { ...third }]} />);

    expect(FakeMarker.instances).toHaveLength(4);
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
  });

  it('replaces what it drew and fits again when the rounds change', async () => {
    const { rerender } = await renderResultMap([first]);
    rerender(<GoogleResultMap bounds={bounds} rounds={[third]} />);

    expect(FakeMap.instances).toHaveLength(1);
    expect(shownMarkers().map((marker) => marker.position)).toEqual([third.actual, third.guess]);
    expect(shownLines().map((line) => line.options.path)).toEqual([[third.guess, third.actual]]);
    expect(map().fitBounds).toHaveBeenCalledTimes(2);
  });

  const outline = [
    { lat: -36.8, lng: 174.6 },
    { lat: -36.8, lng: 174.95 },
    { lat: -36.92, lng: 174.95 },
  ];
  const hole = [
    { lat: -36.82, lng: 174.9 },
    { lat: -36.84, lng: 174.94 },
    { lat: -36.82, lng: 174.94 },
  ];

  it('draws one shape per area, that no click lands on, under the lines', async () => {
    await renderResultMap(
      [first],
      [{ paths: [outline, hole] }, { paths: [hole], color: '#2b7a78' }],
    );

    expect(shownAreas().map((area) => area.options.paths)).toEqual([[outline, hole], [hole]]);
    for (const { map: on, options } of shownAreas()) {
      expect(on).toBe(map());
      expect(options.clickable).toBe(false);
      expect(options.zIndex).toBeLessThan(shownLines()[0].options.zIndex!);
    }
    expect(shownAreas()[1].options).toMatchObject({
      fillColor: '#2b7a78',
      strokeColor: '#2b7a78',
    });
  });

  it('fits the areas as well as the pins', async () => {
    await renderResultMap([first], [{ paths: [outline] }]);

    const [frame] = map().fitBounds.mock.calls[0];
    expect(frame).toEqual({ south: -36.92, west: 174.6, north: -36.8, east: 174.95 });
  });

  it('removes the last areas when they change, and redraws nothing when they do not', async () => {
    const { rerender } = await renderResultMap([first], [{ paths: [outline] }]);
    rerender(
      <GoogleResultMap bounds={bounds} rounds={[first]} areas={[{ paths: [[...outline]] }]} />,
    );
    expect(FakePolygon.instances).toHaveLength(1);

    rerender(<GoogleResultMap bounds={bounds} rounds={[first]} areas={[{ paths: [hole] }]} />);
    expect(shownAreas().map((area) => area.options.paths)).toEqual([[hole]]);

    rerender(<GoogleResultMap bounds={bounds} rounds={[first]} />);
    expect(shownAreas()).toHaveLength(0);
    expect(FakeMap.instances).toHaveLength(1);
  });

  it('removes what it drew on unmount', async () => {
    const { unmount } = await renderResultMap([first, third], [{ paths: [outline] }]);
    const built = map();
    unmount();

    expect(shownAreas()).toHaveLength(0);
    expect(shownMarkers()).toHaveLength(0);
    expect(shownLines()).toHaveLength(0);
    expect(clearInstanceListeners).toHaveBeenCalledWith(built);
  });
});

describe('once Google has rejected the key', () => {
  it('builds no map and says so', async () => {
    vi.mocked(isKeyRejected).mockReturnValue(true);
    render(
      <>
        <GoogleGuessMap {...guessProps({ guess: spot })} />
        <GoogleResultMap bounds={bounds} rounds={[{ actual: spot, guess: spot }]} />
      </>,
    );

    expect(await screen.findAllByText('The map could not load.')).toHaveLength(2);
    expect(FakeMap.instances).toHaveLength(0);
    expect(FakeMarker.instances).toHaveLength(0);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('can take down a map whose listener was never added', async () => {
    // From then on the API's methods do nothing, so they return nothing either.
    vi.spyOn(FakeMap.prototype, 'addListener').mockReturnValue(
      undefined as unknown as ReturnType<FakeMap['addListener']>,
    );
    const { unmount } = await renderGuessMap();

    expect(unmount).not.toThrow();
  });
});

describe('the map selectors with a Google key', () => {
  it('show the Google guess map', async () => {
    const props = guessProps();
    render(<GuessMap {...props} />);

    expect(await screen.findByTestId('google-map')).toBeInTheDocument();
    await waitFor(() => expect(FakeMap.instances).toHaveLength(1));
    map().click(spot);
    expect(props.onGuessChange).toHaveBeenCalledWith(spot);
    expect(screen.queryByTestId('mock-map')).not.toBeInTheDocument();
  });

  it('show the Google result map', async () => {
    render(<ResultMap bounds={bounds} rounds={[{ actual: spot, guess: null }]} />);

    expect(await screen.findByTestId('google-result-map')).toBeInTheDocument();
    await waitFor(() => expect(shownMarkers()).toHaveLength(1));
    expect(screen.queryByTestId('mock-result-map')).not.toBeInTheDocument();
  });
});
