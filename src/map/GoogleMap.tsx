import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { config } from '../app/config';
import type { Bounds, EditorMapProps, GuessMapProps, MapPlace, ResultMapProps } from '../lib/types';
import { loadGoogleMaps } from '../pano/googleLoader';
import { isKeyRejected } from '../pano/lookup';
import { CentreButton, Crosshair } from './controls';
import { useKeyboardFocus } from './useKeyboardFocus';

const GUESS_COLOUR = '#d6453d';
const ANSWER_COLOUR = '#0b1f3a';
const OUTLINE = '#ffffff';
const AREA_FILL_OPACITY = 0.2;

const PAN_MARGIN = 0.25; // how far past the bounds the guess map pans, as a share of their size
const RESULT_FIT_PADDING_PX = 48; // keeps the markers clear of the edges
const RESULT_MAX_ZOOM = 18; // a guess on top of the answer would otherwise zoom to the kerb

// Markers are classic google.maps.Marker objects drawn from inline SVG symbols. The classic
// marker is deprecated but still supported, and unlike the advanced marker it needs no Map ID.
// Both paths are drawn around the marker's position, so neither needs an anchor: the pin is a
// teardrop whose tip is at the origin and whose head is centred on (0, -22).
const PIN_PATH = 'M 0 0 C -3 -8 -10 -13 -10 -22 A 10 10 0 1 1 10 -22 C 10 -13 3 -8 0 0 Z';
const PIN_HEAD_Y = -22;
const DISC_PATH = 'M -8 0 A 8 8 0 1 1 8 0 A 8 8 0 1 1 -8 0 Z';

const SELECTED_PLACE_SCALE = 1.5; // the selected place's disc, against the others'

// A plain road map with a zoom control and nothing else. No map here may offer a way into
// Street View: on the guess map it would give the answer away.
const MAP_OPTIONS: google.maps.MapOptions = {
  mapTypeId: 'roadmap',
  disableDefaultUI: true,
  zoomControl: true,
  streetViewControl: false,
  clickableIcons: false,
};
const GUESS_MAP_OPTIONS: google.maps.MapOptions = { ...MAP_OPTIONS, gestureHandling: 'greedy' };
// The result map keeps Google's default gestures, so it never traps a page that scrolls.
const RESULT_MAP_OPTIONS: google.maps.MapOptions = { ...MAP_OPTIONS, maxZoom: RESULT_MAX_ZOOM };

type Rounds = ResultMapProps['rounds'];
type Areas = NonNullable<ResultMapProps['areas']>;
type Status = 'loading' | 'ready' | 'failed';

function padBounds({ south, west, north, east }: Bounds, share: number): Bounds {
  const lat = (north - south) * share;
  const lng = (east - west) * share;
  return { south: south - lat, west: west - lng, north: north + lat, east: east + lng };
}

// The smallest box holding every answer, guess and area. A lone point has no extent, so it is
// framed with the whole map instead.
function frameOf(bounds: Bounds, rounds: Rounds, areas: Areas): Bounds {
  const points = [
    ...rounds.flatMap(({ actual, guess }) => (guess ? [actual, guess] : [actual])),
    ...areas.flatMap(({ paths }) => paths.flat()),
  ];
  if (points.length < 2) {
    points.push({ lat: bounds.south, lng: bounds.west }, { lat: bounds.north, lng: bounds.east });
  }
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng);
  return {
    south: Math.min(...lats),
    west: Math.min(...lngs),
    north: Math.max(...lats),
    east: Math.max(...lngs),
  };
}

function hasSize(element: HTMLElement): boolean {
  return element.clientWidth > 0 && element.clientHeight > 0;
}

function pinIcon(colour: string): google.maps.Symbol {
  return {
    path: PIN_PATH,
    fillColor: colour,
    fillOpacity: 1,
    strokeColor: OUTLINE,
    strokeWeight: 2,
    labelOrigin: new google.maps.Point(0, PIN_HEAD_Y),
  };
}

function discIcon(): google.maps.Symbol {
  return {
    path: DISC_PATH,
    fillColor: ANSWER_COLOUR,
    fillOpacity: 1,
    strokeColor: OUTLINE,
    strokeWeight: 3,
  };
}

function markerLabel(text: string | undefined): google.maps.MarkerLabel | undefined {
  return text ? { text, color: OUTLINE, fontSize: '11px', fontWeight: '700' } : undefined;
}

// Google's symbols take a colour and not a class, so a token is read from the theme.
function themeColour(token: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
}

// A place on a community map: a disc, larger when selected. A stale one is ringed and marked.
function placeLook(stale: boolean, selected: boolean): google.maps.MarkerOptions {
  const icon = discIcon();
  return {
    icon: {
      ...icon,
      scale: selected ? SELECTED_PLACE_SCALE : 1,
      strokeColor: stale ? themeColour('--color-danger') : icon.strokeColor,
      strokeWeight: stale ? 4 : 2,
    },
    label: stale ? markerLabel('!') : null,
    zIndex: selected ? 2 : 1,
  };
}

type DrawnPlace = { marker: google.maps.Marker; stale: boolean; selected: boolean };

// Brings the markers into line with the places, touching only those that differ: a map may hold
// 500, and drawing them all again on every change would be slow and would flicker. A place never
// moves, so its position is set once.
function drawPlaces(
  map: google.maps.Map,
  drawn: Map<number, DrawnPlace>,
  places: MapPlace[],
  selectedId: number | null,
  onClick: (id: number) => void,
) {
  const gone = new Map(drawn);
  for (const { id, lat, lng, suburbName, stale } of places) {
    gone.delete(id);
    const selected = id === selectedId;
    const shown = drawn.get(id);
    if (!shown) {
      const marker = new google.maps.Marker({
        map,
        position: { lat, lng },
        title: suburbName ?? 'Outside the suburbs', // its name to a screen reader
        ...placeLook(stale, selected),
      });
      marker.addListener('click', () => onClick(id));
      drawn.set(id, { marker, stale, selected });
    } else if (shown.stale !== stale || shown.selected !== selected) {
      shown.marker.setOptions(placeLook(stale, selected));
      drawn.set(id, { marker: shown.marker, stale, selected });
    }
  }
  gone.forEach(({ marker }, id) => {
    marker.setMap(null);
    drawn.delete(id);
  });
}

// An area's outline, filled. Google draws markers over shapes, and the zIndex puts the line between
// a guess and its answer over the area too.
function drawArea(
  map: google.maps.Map,
  { paths, color = ANSWER_COLOUR }: Areas[number],
): google.maps.Polygon {
  return new google.maps.Polygon({
    map,
    paths,
    fillColor: color,
    fillOpacity: AREA_FILL_OPACITY,
    strokeColor: color,
    strokeOpacity: 0.9,
    strokeWeight: 2,
    zIndex: 0,
    clickable: false,
  });
}

// The answer as a disc and the guess as a pin, joined by a line. The label sits on the guess,
// or on the answer when there is no guess.
function drawRound(
  map: google.maps.Map,
  { actual, guess, label, color = GUESS_COLOUR }: Rounds[number],
): (google.maps.Marker | google.maps.Polyline)[] {
  const answer = new google.maps.Marker({
    map,
    position: actual,
    icon: discIcon(),
    label: guess ? undefined : markerLabel(label),
    clickable: false,
  });
  if (!guess) return [answer];
  return [
    answer,
    new google.maps.Marker({
      map,
      position: guess,
      icon: pinIcon(color),
      label: markerLabel(label),
      clickable: false,
    }),
    new google.maps.Polyline({
      map,
      path: [guess, actual],
      strokeColor: color,
      strokeOpacity: 0.9,
      strokeWeight: 3,
      zIndex: 1,
      clickable: false,
    }),
  ];
}

// Loads the Maps script, builds one map in the container and looks after its view as the
// container is resized. The options must keep their identity: new ones build a new map, and
// every map built is a billable load.
function useGoogleMap(options: google.maps.MapOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const lastFit = useRef<{ frame: Bounds; padding: number; pending: boolean } | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps(config.googleMapsApiKey ?? '').then(
      () => {
        // With a rejected key the API's methods do nothing, so there is no map to build.
        if (!cancelled) setStatus(isKeyRejected() ? 'failed' : 'ready');
      },
      () => {
        if (!cancelled) setStatus('failed');
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (status !== 'ready' || !container) return;
    const map = new google.maps.Map(container, options);
    mapRef.current = map;

    const observer = new ResizeObserver(() => {
      if (!hasSize(container)) return;
      const fit = lastFit.current;
      if (fit?.pending) {
        fit.pending = false;
        map.fitBounds(fit.frame, fit.padding);
        return;
      }
      // Keep the same point in the middle as the container grows and shrinks.
      const centre = map.getCenter();
      google.maps.event.trigger(map, 'resize');
      if (centre) map.setCenter(centre);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      google.maps.event.clearInstanceListeners(map);
      mapRef.current = null;
    };
  }, [status, options]);

  // Google ignores a fit while the container has no size (a closed sheet, say), so that fit
  // is made again when the container first gets one.
  const fit = useCallback((frame: Bounds, padding: number) => {
    const container = containerRef.current;
    const map = mapRef.current;
    if (!container || !map) return;
    lastFit.current = { frame, padding, pending: !hasSize(container) };
    map.fitBounds(frame, padding);
  }, []);

  return { containerRef, mapRef, status, fit };
}

// Children are controls of our own. They come before the map in the tab order and are drawn
// over it. A map that a button can act on at its centre shows that centre to the keyboard.
function MapFrame({
  testId,
  containerRef,
  failed,
  crosshair = false,
  children,
}: {
  testId: string;
  containerRef: RefObject<HTMLDivElement | null>;
  failed: boolean;
  crosshair?: boolean;
  children?: ReactNode;
}) {
  const keyboard = useKeyboardFocus();
  return (
    <div data-testid={testId} className="absolute inset-0 bg-surface" {...keyboard.handlers}>
      {children}
      {/* Google owns this element's children, so nothing else renders inside it. It is its
          own stacking context, so nothing Google draws can cover a control of ours. */}
      <div ref={containerRef} className="isolate h-full w-full" />
      {crosshair && keyboard.focused && <Crosshair />}
      {failed && (
        <p
          role="status"
          className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-ink"
        >
          The map could not load.
        </p>
      )}
    </div>
  );
}

export function GoogleGuessMap({ bounds, guess, onGuessChange, disabled = false }: GuessMapProps) {
  const { south, west, north, east } = bounds;
  const lat = guess?.lat ?? null;
  const lng = guess?.lng ?? null;

  const { containerRef, mapRef, status, fit } = useGoogleMap(GUESS_MAP_OPTIONS);
  const markerRef = useRef<google.maps.Marker | null>(null);

  // The latest props the click listener needs, so a new callback never rebuilds the map.
  const latest = useRef({ onGuessChange, disabled });
  useEffect(() => {
    latest.current = { onGuessChange, disabled };
  });

  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    const onClick = (event: google.maps.MapMouseEvent) => {
      if (latest.current.disabled || !event.latLng) return;
      latest.current.onGuessChange({ lat: event.latLng.lat(), lng: event.latLng.lng() });
    };
    // Undefined when Google rejects the key at the wrong moment: its methods then return nothing.
    const listener = map.addListener('click', onClick) as google.maps.MapsEventListener | undefined;
    // One marker, moved as the guess moves. Clicks pass through it, so the pin can be
    // nudged a little.
    const marker = new google.maps.Marker({ icon: pinIcon(GUESS_COLOUR), clickable: false });
    markerRef.current = marker;
    return () => {
      listener?.remove();
      marker.setMap(null);
      markerRef.current = null;
    };
  }, [status, mapRef]);

  // The view changes only with the bounds: moving the pin never re-centres the map.
  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    const area = { south, west, north, east };
    // The restriction moves first, or the old one would hold the new fit back.
    map.setOptions({ restriction: { latLngBounds: padBounds(area, PAN_MARGIN) } });
    fit(area, 0);
  }, [status, mapRef, fit, south, west, north, east]);

  useEffect(() => {
    if (status !== 'ready') return;
    mapRef.current?.setOptions({ draggableCursor: disabled ? null : 'crosshair' });
  }, [status, mapRef, disabled]);

  useEffect(() => {
    const marker = markerRef.current;
    if (status !== 'ready' || !marker) return;
    if (lat === null || lng === null) {
      marker.setMap(null);
      return;
    }
    marker.setPosition({ lat, lng });
    marker.setMap(mapRef.current);
  }, [status, mapRef, lat, lng]);

  // The keyboard way to place the pin: Google's own keys pan and zoom the map, and this puts
  // the pin where the map is centred.
  function placeAtCentre() {
    const centre = mapRef.current?.getCenter();
    if (disabled || !centre) return;
    onGuessChange({ lat: centre.lat(), lng: centre.lng() });
  }

  return (
    <MapFrame
      testId="google-map"
      containerRef={containerRef}
      failed={status === 'failed'}
      crosshair
    >
      {status === 'ready' && (
        <CentreButton label="Place pin at map centre" disabled={disabled} onClick={placeAtCentre} />
      )}
    </MapFrame>
  );
}

export function GoogleResultMap({ bounds, rounds, areas = [] }: ResultMapProps) {
  const { south, west, north, east } = bounds;
  const { containerRef, mapRef, status, fit } = useGoogleMap(RESULT_MAP_OPTIONS);

  // The arrays are usually rebuilt on every render, so the drawing follows their content.
  const contentKey = JSON.stringify({ rounds, areas });
  const drawn = useMemo(
    () => JSON.parse(contentKey) as { rounds: Rounds; areas: Areas },
    [contentKey],
  );

  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    const overlays = [
      ...drawn.areas.map((area) => drawArea(map, area)),
      ...drawn.rounds.flatMap((round) => drawRound(map, round)),
    ];
    const frame = frameOf({ south, west, north, east }, drawn.rounds, drawn.areas);
    fit(frame, RESULT_FIT_PADDING_PX);
    return () => overlays.forEach((overlay) => overlay.setMap(null));
  }, [status, mapRef, fit, drawn, south, west, north, east]);

  return (
    <MapFrame
      testId="google-result-map"
      containerRef={containerRef}
      failed={status === 'failed'}
    />
  );
}

export function GoogleEditorMap(props: EditorMapProps) {
  const { bounds, places, draft, selectedId, onPick, onSelect, disabled = false } = props;
  const { south, west, north, east } = bounds;
  const lat = draft?.lat ?? null;
  const lng = draft?.lng ?? null;

  // Google's default gestures here too: the map maker's page may scroll.
  const { containerRef, mapRef, status, fit } = useGoogleMap(MAP_OPTIONS);
  const draftRef = useRef<google.maps.Marker | null>(null);
  const drawnRef = useRef(new Map<number, DrawnPlace>());

  // The latest props the click listeners need.
  const latest = useRef({ onPick, onSelect, disabled });
  useEffect(() => {
    latest.current = { onPick, onSelect, disabled };
  });

  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    const onClick = (event: google.maps.MapMouseEvent) => {
      if (latest.current.disabled || !event.latLng) return;
      latest.current.onPick({ lat: event.latLng.lat(), lng: event.latLng.lng() });
    };
    // Undefined when Google rejects the key at the wrong moment, as on the guess map.
    const listener = map.addListener('click', onClick) as google.maps.MapsEventListener | undefined;
    // Over the places, and clicks pass through it.
    const marker = new google.maps.Marker({
      icon: pinIcon(GUESS_COLOUR),
      clickable: false,
      zIndex: 3,
    });
    draftRef.current = marker;
    const drawn = drawnRef.current;
    return () => {
      listener?.remove();
      marker.setMap(null);
      draftRef.current = null;
      drawn.forEach((place) => place.marker.setMap(null));
      drawn.clear();
    };
  }, [status, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    drawPlaces(map, drawnRef.current, places, selectedId, (id) => {
      if (!latest.current.disabled) latest.current.onSelect(id);
    });
  }, [status, mapRef, places, selectedId]);

  // The view changes only with the bounds: places come and go without moving it.
  useEffect(() => {
    if (status !== 'ready') return;
    fit({ south, west, north, east }, 0);
  }, [status, fit, south, west, north, east]);

  useEffect(() => {
    if (status !== 'ready') return;
    mapRef.current?.setOptions({ draggableCursor: disabled ? null : 'crosshair' });
  }, [status, mapRef, disabled]);

  useEffect(() => {
    const marker = draftRef.current;
    if (status !== 'ready' || !marker) return;
    if (lat === null || lng === null) {
      marker.setMap(null);
      return;
    }
    marker.setPosition({ lat, lng });
    marker.setMap(mapRef.current);
  }, [status, mapRef, lat, lng]);

  function pickCentre() {
    const centre = mapRef.current?.getCenter();
    if (disabled || !centre) return;
    onPick({ lat: centre.lat(), lng: centre.lng() });
  }

  return (
    <MapFrame
      testId="google-editor-map"
      containerRef={containerRef}
      failed={status === 'failed'}
      crosshair
    >
      {status === 'ready' && (
        <CentreButton label="Put a place at the centre" disabled={disabled} onClick={pickCentre} />
      )}
    </MapFrame>
  );
}
