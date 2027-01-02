// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boundsContains, haversineM } from '../lib/geo';
import type { Bounds } from '../lib/types';
import { getMap, OFFICIAL_MAPS } from './maps';

// The maps whose roads cannot give 1,500 points 60 m apart, as recorded in data/geo/README.md.
const SHORTFALLS: Record<string, number> = { 'city-centre': 1101 };

const text = readFileSync('public/data/candidates.json', 'utf8');
const candidates = JSON.parse(text) as { release: string; points: [number, number][] };
const points = candidates.points.map(([lat, lng]) => ({ lat, lng }));

function countInside(bounds: Bounds, of: typeof points): number {
  return of.filter((point) => boundsContains(bounds, point)).length;
}

describe('public/data/candidates.json', () => {
  it('holds between 18,000 and 22,000 points', () => {
    expect(points.length).toBeGreaterThanOrEqual(18_000);
    expect(points.length).toBeLessThanOrEqual(22_000);
  });

  it('keeps every point inside the All Auckland bounds', () => {
    const auckland = getMap('auckland');
    const outside = points.filter((point) => !auckland || !boundsContains(auckland.bounds, point));
    expect(outside).toEqual([]);
  });

  it('keeps the first 2,000 points at least 60 m apart', () => {
    // From south to north, each has to be measured only against the few on about its own latitude.
    const first = points
      .slice(0, 2000)
      .map((point, index) => ({ ...point, number: index + 1 }))
      .sort((a, b) => a.lat - b.lat);
    const tooClose: string[] = [];
    first.forEach((point, index) => {
      for (let i = index + 1; i < first.length; i += 1) {
        const other = first[i];
        if (other.lat - point.lat > 0.001) break; // 111 m
        const distanceM = haversineM(point, other);
        if (distanceM < 60) {
          tooClose.push(`${point.number} and ${other.number}: ${distanceM.toFixed(1)} m`);
        }
      }
    });
    expect(tooClose).toEqual([]);
  });

  it.each(OFFICIAL_MAPS.filter((map) => !(map.slug in SHORTFALLS)))(
    'has at least 1,500 points on $slug',
    ({ bounds }) => {
      expect(countInside(bounds, points)).toBeGreaterThanOrEqual(1500);
    },
  );

  it.each(Object.entries(SHORTFALLS))(
    'has the recorded shortfall on %s: %i points',
    (slug, count) => {
      const map = getMap(slug);
      expect(map && countInside(map.bounds, points)).toBe(count);
    },
  );

  // The order of the file was dealt among the eight first maps. `north` was added later, so its
  // points come only with the turns of All Auckland, and it needs more of the file checked.
  it.each(OFFICIAL_MAPS.filter((map) => map.slug !== 'north'))(
    'deals at least 150 of the first 1,600 points to $slug',
    ({ bounds }) => {
      expect(countInside(bounds, points.slice(0, 1600))).toBeGreaterThanOrEqual(150);
    },
  );

  it('deals at least 150 of the first 3,200 points to north', () => {
    expect(countInside(getMap('north')!.bounds, points.slice(0, 3200))).toBeGreaterThanOrEqual(150);
  });

  it('is under 700 kB', () => {
    expect(Buffer.byteLength(text)).toBeLessThan(700_000);
  });
});
