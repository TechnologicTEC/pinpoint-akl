import { MAP_SIZE } from './suburbShapes';

/** The part of the map that is in view: its middle, in the picture's units, and how close. */
export type MapView = { x: number; y: number; zoom: number };

export const MAX_ZOOM = 8;
const CLOSE_UP = 4;

export const WHOLE_MAP: MapView = { x: MAP_SIZE.width / 2, y: MAP_SIZE.height / 2, zoom: 1 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The nearest view that shows nothing beyond the edges of the picture. */
function held({ x, y, zoom }: MapView): MapView {
  const near = clamp(zoom, 1, MAX_ZOOM);
  const halfWidth = MAP_SIZE.width / near / 2;
  const halfHeight = MAP_SIZE.height / near / 2;
  return {
    x: clamp(x, halfWidth, MAP_SIZE.width - halfWidth),
    y: clamp(y, halfHeight, MAP_SIZE.height - halfHeight),
    zoom: near,
  };
}

export function zoomTo(view: MapView, zoom: number): MapView {
  return held({ ...view, zoom });
}

export function moveBy(view: MapView, dx: number, dy: number): MapView {
  return held({ ...view, x: view.x + dx, y: view.y + dy });
}

/** Close enough to make out one suburb, with this point as near the middle as the edges allow. */
export function lookAt(view: MapView, { x, y }: { x: number; y: number }): MapView {
  return held({ x, y, zoom: Math.max(view.zoom, CLOSE_UP) });
}

export function viewBoxOf({ x, y, zoom }: MapView): string {
  const width = MAP_SIZE.width / zoom;
  const height = MAP_SIZE.height / zoom;
  return `${x - width / 2} ${y - height / 2} ${width} ${height}`;
}
