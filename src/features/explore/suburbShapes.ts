/** One suburb as the site's suburb file has it. Positions are [longitude, latitude]. */
export type SuburbFeature = {
  properties: { id: string; name: string; kind: string; aliases: string[] };
  geometry:
    | { type: 'Polygon'; coordinates: [number, number][][] }
    | { type: 'MultiPolygon'; coordinates: [number, number][][][] };
};

type Size = { width: number; height: number };
type Point = [x: number, y: number];
/** An outline, then any holes in it. */
type Polygon = Point[][];

/** The picture's own units. Its proportions are those of the area the file covers. */
export const MAP_SIZE: Size = { width: 1000, height: 950 };

const STEP = 0.5; // units: points of an outline are at least this far apart
const GRID = 8; // places tried across and down a suburb to find where its letter goes

const mercatorX = (lng: number) => (lng * Math.PI) / 180;
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

const polygonsOf = ({ geometry }: SuburbFeature) =>
  geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

const snap = (value: number) => Math.round(value / STEP) * STEP;

/**
 * The ring without the points that are too close to the one before to be told apart. Snapped to a
 * grid first, a border comes out the same from both of its sides and leaves no gap between them.
 */
function thin(ring: Point[]): Point[] {
  const kept: Point[] = [];
  for (const [x, y] of ring) {
    const point: Point = [snap(x), snap(y)];
    const last = kept.at(-1);
    if (!last || last[0] !== point[0] || last[1] !== point[1]) kept.push(point);
  }
  kept.pop(); // A ring ends where it began, and the path closes itself.
  // A rock can be smaller than the grid. It keeps its points, as it still needs a shape.
  return kept.length < 3 ? ring.slice(0, -1) : kept;
}

/** Each feature's polygons in the units of a picture that just holds them all. */
function project(features: SuburbFeature[], { width, height }: Size): Polygon[][] {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lng, lat] of features.flatMap(polygonsOf).flat(2)) {
    west = Math.min(west, mercatorX(lng));
    east = Math.max(east, mercatorX(lng));
    south = Math.min(south, mercatorY(lat));
    north = Math.max(north, mercatorY(lat));
  }
  const scale = Math.min(width / (east - west), height / (north - south));
  const left = (width - (east - west) * scale) / 2;
  const top = (height - (north - south) * scale) / 2;
  const toPoint = ([lng, lat]: [number, number]): Point => [
    left + (mercatorX(lng) - west) * scale,
    top + (north - mercatorY(lat)) * scale,
  ];
  return features.map((feature) =>
    polygonsOf(feature).map((rings) => rings.map((ring) => thin(ring.map(toPoint)))),
  );
}

/** A number for a path, as short as it can be: '.5' for 0.5, and no space before a minus. */
function short(value: number): string {
  const text = String(Math.round(value * 10) / 10).replace(/^(-?)0\./, '$1.');
  return value < 0 && text !== '0' ? text : ` ${text}`;
}

/** The ring as a path. Each point is given from the one before, which halves the text. */
function toPath(ring: Point[]): string {
  const [[startX, startY], ...rest] = ring;
  let [x, y] = [startX, startY];
  let path = `M${short(x)}${short(y)}l`;
  for (const [nextX, nextY] of rest) {
    path += short(nextX - x) + short(nextY - y);
    x = nextX;
    y = nextY;
  }
  return `${path}z`;
}

/** Every feature as the path of an SVG of this size. Holes need the even-odd fill rule. */
export function toShapes(
  features: SuburbFeature[],
  size: Size,
): { id: string; name: string; d: string }[] {
  const projected = project(features, size);
  return features.map(({ properties: { id, name } }, index) => ({
    id,
    name,
    d: projected[index].flat().map(toPath).join(''),
  }));
}

/** A place inside a suburb, and how far from it the nearest edge is. */
export type Spot = { x: number; y: number; room: number };

/** How far the point is from the nearest edge if that is over `least`, or else 0. */
function roomAt(polygon: Polygon, x: number, y: number, least: number): number {
  let inside = false;
  let nearest = Infinity; // squared, as is the comparison
  for (const ring of polygon) {
    let [x1, y1] = ring[ring.length - 1];
    for (const [x2, y2] of ring) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      if (y1 > y !== y2 > y && x < x1 + ((y - y1) / dy) * dx) inside = !inside;
      const along = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1);
      const held = Math.min(1, Math.max(0, along));
      const offX = x - x1 - held * dx;
      const offY = y - y1 - held * dy;
      nearest = Math.min(nearest, offX * offX + offY * offY);
      if (nearest <= least * least) return 0;
      x1 = x2;
      y1 = y2;
    }
  }
  return inside ? Math.sqrt(nearest) : 0;
}

/** Where each suburb has the most room around it, by id: the place for its letter. */
export function roomiestSpots(features: SuburbFeature[], size: Size): Map<string, Spot> {
  const projected = project(features, size);
  return new Map(
    features.map(({ properties: { id } }, index) => {
      let best: Spot | null = null;
      for (const polygon of projected[index]) {
        const xs = polygon[0].map(([x]) => x);
        const ys = polygon[0].map(([, y]) => y);
        const [left, top] = [Math.min(...xs), Math.min(...ys)];
        const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
        best ??= { x: left + width / 2, y: top + height / 2, room: 0 };
        for (let cell = 0; cell < GRID * GRID; cell++) {
          const x = left + (((cell % GRID) + 0.5) / GRID) * width;
          const y = top + ((Math.floor(cell / GRID) + 0.5) / GRID) * height;
          const room = roomAt(polygon, x, y, best.room);
          if (room > best.room) best = { x, y, room };
        }
      }
      return [id, best!];
    }),
  );
}
