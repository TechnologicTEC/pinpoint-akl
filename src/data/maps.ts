import { boundsContains, boundsDiagonalM } from '../lib/geo';
import type { Bounds, MapInfo } from '../lib/types';
import { SEED_LOCATIONS, type SeedLocation } from './seedLocations';

type MapDefinition = Pick<MapInfo, 'slug' | 'name' | 'description' | 'bounds'>;

// Slugs, names and bounds come from the "Official maps" table of the design spec, in its order.
const MAP_DEFINITIONS: readonly MapDefinition[] = [
  {
    slug: 'auckland',
    name: 'All Auckland',
    description:
      'All of Auckland on one map, from the Hibiscus Coast down to Drury and from Piha out to Waiheke.',
    bounds: { south: -37.12, west: 174.45, north: -36.55, east: 175.2 },
  },
  {
    slug: 'city-centre',
    name: 'City Centre',
    description:
      'The downtown streets from the waterfront up to Karangahape Road, with Ponsonby Road and Parnell at the edges.',
    bounds: { south: -36.865, west: 174.745, north: -36.835, east: 174.785 },
  },
  {
    slug: 'central',
    name: 'Central Isthmus',
    description:
      'The isthmus between the two harbours, from Avondale and Point Chevalier across to Mission Bay and Panmure.',
    bounds: { south: -36.94, west: 174.68, north: -36.83, east: 174.87 },
  },
  {
    slug: 'north-shore',
    name: 'North Shore',
    description:
      'Over the harbour bridge, from Devonport and Takapuna up the bays to Albany and Long Bay.',
    bounds: { south: -36.83, west: 174.68, north: -36.68, east: 174.8 },
  },
  {
    slug: 'west',
    name: 'West',
    description:
      'Out west, from New Lynn and Te Atatū through Henderson to the foot of the Waitākere Ranges.',
    bounds: { south: -36.97, west: 174.5, north: -36.78, east: 174.7 },
  },
  {
    slug: 'south',
    name: 'South',
    description:
      'South Auckland, from Māngere and Ōtāhuhu through Manukau and Manurewa down to Papakura and Drury.',
    bounds: { south: -37.12, west: 174.72, north: -36.92, east: 175.0 },
  },
  {
    slug: 'east',
    name: 'East',
    description:
      'The eastern suburbs either side of the Tāmaki River, from Glendowie and Panmure to Howick, Botany and Beachlands.',
    bounds: { south: -36.95, west: 174.85, north: -36.84, east: 175.0 },
  },
  {
    slug: 'waiheke',
    name: 'Waiheke and Gulf',
    description:
      'The villages and beach roads of Waiheke Island, from Oneroa along to Onetangi and Rocky Bay.',
    bounds: { south: -36.85, west: 174.98, north: -36.75, east: 175.2 },
  },
  {
    slug: 'north',
    name: 'Hibiscus Coast and North',
    description:
      'North of Long Bay: Orewa, Silverdale and the Whangaparāoa Peninsula, and inland through Dairy Flat and Wainui to Kaukapakapa.',
    bounds: { south: -36.68, west: 174.45, north: -36.55, east: 174.86 },
  },
];

function seedsInside(bounds: Bounds): SeedLocation[] {
  return SEED_LOCATIONS.filter((seed) => boundsContains(bounds, seed));
}

/** The nine official maps. Scale and location count are worked out when the module loads. */
export const OFFICIAL_MAPS: readonly MapInfo[] = MAP_DEFINITIONS.map((definition) => ({
  ...definition,
  scaleM: boundsDiagonalM(definition.bounds),
  locationCount: seedsInside(definition.bounds).length,
}));

export function getMap(slug: string): MapInfo | undefined {
  return OFFICIAL_MAPS.find((map) => map.slug === slug);
}

/** The seeds inside the bounds of a map, as a new array. Empty for a slug that is not a map. */
export function seedsForMap(slug: string): SeedLocation[] {
  const map = getMap(slug);
  return map ? seedsInside(map.bounds) : [];
}
