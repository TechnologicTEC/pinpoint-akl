// The community maps and places that the tests of map pages start from.
import type { CommunityMap, Profile } from '../../lib/onlineTypes';
import type { MapPlace } from '../../lib/types';

/** A player on a server that has community maps. */
export const PLAYER = { nickname: 'Tūī', rating: 1000, bestStreak: 0 } as Profile;

/** Somebody else's published map. */
export function communityMap(overrides: Partial<CommunityMap> = {}): CommunityMap {
  return {
    slug: 'abcd2345',
    name: 'Volcano loop',
    description: 'Around the cones, bottom to top.',
    bounds: { south: -36.94, west: 174.72, north: -36.86, east: 174.82 },
    scaleM: 12_000,
    locationCount: 42,
    online: true,
    kind: 'community',
    author: { playerId: 'p2', nickname: 'Kererū' },
    plays: 12,
    likes: 3,
    liked: false,
    isMine: false,
    published: true,
    publishedAt: '2027-01-02T08:00:00Z',
    createdAt: '2027-01-01T08:00:00Z',
    ...overrides,
  };
}

/** The player's own map, not published yet. */
export function draftMap(overrides: Partial<CommunityMap> = {}): CommunityMap {
  return communityMap({
    author: { playerId: 'p1', nickname: 'Tūī' },
    isMine: true,
    published: false,
    publishedAt: null,
    online: false,
    plays: 0,
    likes: 0,
    ...overrides,
  });
}

/** Places a kilometre or so apart, numbered from 1. */
export function mapPlace(n: number, overrides: Partial<MapPlace> = {}): MapPlace {
  return {
    id: n,
    lat: -36.9 + n * 0.01,
    lng: 174.7 + n * 0.01,
    suburbName: `Suburb ${n}`,
    stale: false,
    ...overrides,
  };
}

export const mapPlaces = (count: number) =>
  Array.from({ length: count }, (_, index) => mapPlace(index + 1));
