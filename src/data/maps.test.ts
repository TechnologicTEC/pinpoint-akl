// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { boundsContains, boundsDiagonalM } from '../lib/geo';
import { OFFICIAL_MAPS, getMap, seedsForMap } from './maps';
import { SEED_LOCATIONS } from './seedLocations';

// Slug, name, south, west, north, east: the "Official maps" table of the design spec.
const SPEC_TABLE = [
  ['auckland', 'All Auckland', -37.12, 174.45, -36.55, 175.2],
  ['city-centre', 'City Centre', -36.865, 174.745, -36.835, 174.785],
  ['central', 'Central Isthmus', -36.94, 174.68, -36.83, 174.87],
  ['north-shore', 'North Shore', -36.83, 174.68, -36.68, 174.8],
  ['west', 'West', -36.97, 174.5, -36.78, 174.7],
  ['south', 'South', -37.12, 174.72, -36.92, 175.0],
  ['east', 'East', -36.95, 174.85, -36.84, 175.0],
  ['waiheke', 'Waiheke and Gulf', -36.85, 174.98, -36.75, 175.2],
  ['north', 'Hibiscus Coast and North', -36.68, 174.45, -36.55, 174.86],
] as const;

describe('OFFICIAL_MAPS', () => {
  it('lists the nine maps in the order of the spec table', () => {
    expect(OFFICIAL_MAPS.map((map) => map.slug)).toEqual([
      'auckland',
      'city-centre',
      'central',
      'north-shore',
      'west',
      'south',
      'east',
      'waiheke',
      'north',
    ]);
  });

  it.each(SPEC_TABLE)(
    'gives %s the name and bounds of the spec table',
    (slug, name, south, west, north, east) => {
      const map = OFFICIAL_MAPS.find((candidate) => candidate.slug === slug);
      expect(map?.name).toBe(name);
      expect(map?.bounds).toEqual({ south, west, north, east });
    },
  );

  it('takes the scale of every map from its bounds diagonal', () => {
    for (const map of OFFICIAL_MAPS) {
      expect(map.scaleM).toBe(boundsDiagonalM(map.bounds));
    }
    expect(getMap('auckland')?.scaleM).toBeCloseTo(92045.016, 2);
    expect(getMap('city-centre')?.scaleM).toBeCloseTo(4878.073, 2);
  });

  it('counts the seeds inside every map', () => {
    for (const map of OFFICIAL_MAPS) {
      expect(map.locationCount).toBe(seedsForMap(map.slug).length);
      expect(map.locationCount).toBeGreaterThan(0);
    }
  });

  it('describes every map in one sentence', () => {
    for (const map of OFFICIAL_MAPS) {
      expect(map.description).toMatch(/^[^.!?]{20,}\.$/);
    }
  });
});

describe('the north map', () => {
  it('holds places north of Long Bay, and none at Long Bay itself', () => {
    const { bounds } = getMap('north')!;
    expect(boundsContains(bounds, { lat: -36.5874, lng: 174.6953 })).toBe(true); // Orewa
    expect(boundsContains(bounds, { lat: -36.6123, lng: 174.5831 })).toBe(true); // Kaukapakapa
    expect(boundsContains(bounds, { lat: -36.69, lng: 174.75 })).toBe(false); // Long Bay
  });

  it('has the 21 sample places inside its bounds', () => {
    expect(seedsForMap('north')).toHaveLength(21);
  });
});

describe('getMap', () => {
  it('finds a map by its slug', () => {
    expect(getMap('north-shore')).toBe(OFFICIAL_MAPS[3]);
    expect(getMap('waiheke')?.name).toBe('Waiheke and Gulf');
  });

  it('is undefined for a slug that is not an official map', () => {
    expect(getMap('nowhere')).toBeUndefined();
    expect(getMap('')).toBeUndefined();
    expect(getMap('Auckland')).toBeUndefined();
  });
});

describe('seedsForMap', () => {
  it('returns every seed for the map that covers the whole region', () => {
    expect(seedsForMap('auckland')).toEqual([...SEED_LOCATIONS]);
  });

  it('returns exactly the seeds inside the bounds of the map', () => {
    for (const map of OFFICIAL_MAPS) {
      const expected = SEED_LOCATIONS.filter((seed) => boundsContains(map.bounds, seed));
      expect(seedsForMap(map.slug)).toEqual(expected);
    }
  });

  it('puts a seed in every map whose bounds contain it', () => {
    const cityCentreIds = seedsForMap('city-centre').map((seed) => seed.id);
    const centralIds = new Set(seedsForMap('central').map((seed) => seed.id));
    expect(cityCentreIds.every((id) => centralIds.has(id))).toBe(true);
    expect(centralIds.size).toBeGreaterThan(cityCentreIds.length);
  });

  it('returns a new array each time, so a caller may reorder its copy', () => {
    const first = seedsForMap('waiheke');
    first.reverse();
    first.pop();
    expect(seedsForMap('waiheke')).toHaveLength(first.length + 1);
    expect(seedsForMap('waiheke')).not.toEqual(first);
  });

  it('is empty for a slug that is not an official map', () => {
    expect(seedsForMap('nowhere')).toEqual([]);
  });
});
