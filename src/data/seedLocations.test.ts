// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { boundsContains, haversineM } from '../lib/geo';
import { getMap, seedsForMap } from './maps';
import { SEED_LOCATIONS } from './seedLocations';

const MIN_SPACING_M = 150;

describe('SEED_LOCATIONS', () => {
  it('holds at least 430 seeds', () => {
    expect(SEED_LOCATIONS.length).toBeGreaterThanOrEqual(430);
  });

  it('gives every seed a unique id of the form seed-000', () => {
    for (const seed of SEED_LOCATIONS) {
      expect(seed.id).toMatch(/^seed-\d{3}$/);
    }
    expect(new Set(SEED_LOCATIONS.map((seed) => seed.id)).size).toBe(SEED_LOCATIONS.length);
  });

  it('labels every seed with its road and suburb', () => {
    for (const seed of SEED_LOCATIONS) {
      expect(seed.name).toMatch(/^\S.*, \S.*$/);
    }
  });

  it('gives coordinates to six decimal places', () => {
    for (const seed of SEED_LOCATIONS) {
      expect(Number(seed.lat.toFixed(6))).toBe(seed.lat);
      expect(Number(seed.lng.toFixed(6))).toBe(seed.lng);
    }
  });

  it('keeps every seed inside the All Auckland bounds', () => {
    const auckland = getMap('auckland');
    expect(auckland?.bounds).toEqual({ south: -37.12, west: 174.45, north: -36.55, east: 175.2 });
    const outside = SEED_LOCATIONS.filter(
      (seed) => !auckland || !boundsContains(auckland.bounds, seed),
    );
    expect(outside).toEqual([]);
  });

  it.each([
    ['city-centre', 30],
    ['central', 95],
    ['north-shore', 70],
    ['west', 70],
    ['south', 80],
    ['east', 45],
    ['waiheke', 22],
    ['north', 20],
  ])('has enough seeds for a varied game on %s (at least %i)', (slug, minimum) => {
    expect(seedsForMap(slug).length).toBeGreaterThanOrEqual(minimum);
  });

  it('has at least 60 seeds in the central suburbs outside the city centre', () => {
    const cityCentre = new Set(seedsForMap('city-centre'));
    const outside = seedsForMap('central').filter((seed) => !cityCentre.has(seed));
    expect(outside.length).toBeGreaterThanOrEqual(60);
  });

  it('keeps every pair of seeds more than 150 m apart', () => {
    const tooClose: string[] = [];
    for (let i = 0; i < SEED_LOCATIONS.length; i += 1) {
      for (let j = i + 1; j < SEED_LOCATIONS.length; j += 1) {
        const a = SEED_LOCATIONS[i];
        const b = SEED_LOCATIONS[j];
        const distanceM = haversineM(a, b);
        if (distanceM <= MIN_SPACING_M) {
          tooClose.push(`${a.id} (${a.name}) and ${b.id} (${b.name}): ${Math.round(distanceM)} m`);
        }
      }
    }
    expect(tooClose).toEqual([]);
  });
});
