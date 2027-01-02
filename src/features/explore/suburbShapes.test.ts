// @vitest-environment node
import { describe, expect, it } from 'vitest';
import suburbsText from '../../../data/geo/suburbs.geojson?raw';
import { MAP_SIZE, roomiestSpots, toShapes, type SuburbFeature } from './suburbShapes';

const { features } = JSON.parse(suburbsText) as { features: SuburbFeature[] };

/** Every point of a path. Each ring is a move, then lines that go on from the point before. */
function pointsOf(d: string): [number, number][] {
  return [...d.matchAll(/M([^l]+)l([^z]+)z/g)].flatMap(([, start, steps]) => {
    const [x, y, ...rest] = (start + ' ' + steps).match(/-?(?:\d*\.)?\d+/g)!.map(Number);
    const points: [number, number][] = [[x, y]];
    for (let i = 0; i < rest.length; i += 2) {
      const [lastX, lastY] = points[points.length - 1];
      points.push([lastX + rest[i], lastY + rest[i + 1]]);
    }
    return points;
  });
}

const square = (west: number, south: number, side: number): [number, number][] => [
  [west, south],
  [west + side, south],
  [west + side, south + side],
  [west, south + side],
  [west, south],
];

const feature = (id: string, coordinates: [number, number][][]): SuburbFeature => ({
  properties: { id, name: id, kind: 'suburb', aliases: [] },
  geometry: { type: 'Polygon', coordinates },
});

describe('toShapes', () => {
  it('turns every feature of the real file into a shape, all inside the picture, under 250 kB', () => {
    const shapes = toShapes(features, MAP_SIZE);

    expect(shapes.map(({ id, name }) => ({ id, name }))).toEqual(
      features.map(({ properties: { id, name } }) => ({ id, name })),
    );
    for (const { d } of shapes) {
      expect(d).toMatch(/^(M[-\d. ]+l[-\d. ]+z)+$/);
      const points = pointsOf(d);
      expect(points.length).toBeGreaterThanOrEqual(3);
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      expect(Math.min(...xs, ...ys)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(MAP_SIZE.width);
      expect(Math.max(...ys)).toBeLessThanOrEqual(MAP_SIZE.height);
    }
    const size = shapes.reduce((total, { d }) => total + d.length, 0);
    expect(size).toBeLessThan(250_000);
  });

  it('has north at the top, west on the left, and the true shape of the ground', () => {
    // One degree of each: on the ground, and in Mercator, it is taller than it is wide.
    const points = pointsOf(
      toShapes([feature('a', [square(174, -37, 1)])], { width: 100, height: 100 })[0].d,
    );
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);

    expect(points[0][0]).toBe(Math.min(...xs)); // the first corner is the south-west one
    expect(points[0][1]).toBe(Math.max(...ys));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(100, 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(100 * Math.cos((36.5 * Math.PI) / 180), 0);
  });

  it('drops a point closer than half a unit to the last one', () => {
    const ring = square(174, -37, 1);
    const crowded: [number, number][] = [ring[0], [174.001, -37], [174.002, -37], ...ring.slice(1)];
    const size = { width: 100, height: 100 };

    expect(toShapes([feature('a', [crowded])], size)[0].d).toBe(
      toShapes([feature('a', [ring])], size)[0].d,
    );
  });

  it('draws the border between two neighbours the same from both sides', () => {
    // The same six points, in the order of each one's own ring.
    const border = [0, 0.13, 0.31, 0.52, 0.77, 1].map((y, i): [number, number] => [
      174.5 + (i % 2) * 0.07,
      -37 + y,
    ]);
    const west = [[174, -36], [174, -37], ...border, [174, -36]] as [number, number][];
    const east = [[175, -37], [175, -36], ...border.toReversed(), [175, -37]] as [number, number][];
    const [one, other] = toShapes([feature('west', [west]), feature('east', [east])], {
      width: 100,
      height: 100,
    }).map(({ d }) => pointsOf(d).map(String));

    expect(one.filter((point) => other.includes(point))).toHaveLength(border.length);
  });

  it('writes a number over ten with its nought', () => {
    const [{ d }] = toShapes([feature('a', [square(174, -37, 1)])], { width: 10.5, height: 99 });
    expect(Math.max(...pointsOf(d).map(([x]) => x))).toBe(10.5);
  });

  it('draws a hole as a ring of its own', () => {
    const [{ d }] = toShapes(
      [feature('a', [square(174, -37, 1), square(174.4, -36.6, 0.2)])],
      { width: 100, height: 100 },
    );
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d.match(/z/g)).toHaveLength(2);
  });
});

describe('roomiestSpots', () => {
  it('finds the middle of a square, and how far it is from the edge', () => {
    const spot = roomiestSpots([feature('a', [square(174, -37, 1)])], { width: 100, height: 100 });
    const { x, y, room } = spot.get('a')!;
    expect(Math.abs(x - 50)).toBeLessThan(6);
    expect(Math.abs(y - 50)).toBeLessThan(15); // it is a little taller than it is wide
    expect(room).toBeGreaterThan(30);
    expect(room).toBeLessThanOrEqual(41);
  });

  it('keeps out of a hole', () => {
    const spot = roomiestSpots(
      [feature('a', [square(174, -37, 1), square(174.2, -36.8, 0.6)])],
      { width: 100, height: 100 },
    ).get('a')!;
    expect(spot.room).toBeLessThan(15);
    expect(spot.room).toBeGreaterThan(5);
  });

  it('has a spot for every suburb of the real file', () => {
    const spots = roomiestSpots(features, MAP_SIZE);
    expect(spots.size).toBe(features.length);
    const auckland = features.find(({ properties }) => properties.name === 'Takapuna')!;
    expect(spots.get(auckland.properties.id)!.room).toBeGreaterThan(5);
  });
});
