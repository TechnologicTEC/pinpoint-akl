// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_M, boundsCenter, boundsContains, boundsDiagonalM, haversineM } from './geo';
import type { Bounds } from './types';

const sky = { lat: -36.848448, lng: 174.762191 };
const auckland: Bounds = { south: -37.12, west: 174.45, north: -36.55, east: 175.2 };
const cityCentre: Bounds = { south: -36.865, west: 174.745, north: -36.835, east: 174.785 };

describe('haversineM', () => {
  it('uses the mean Earth radius', () => {
    expect(EARTH_RADIUS_M).toBe(6371008.8);
  });

  it('is zero between a point and itself', () => {
    expect(haversineM(sky, sky)).toBe(0);
  });

  it('measures known distances across Auckland', () => {
    expect(haversineM(sky, { lat: -36.877, lng: 174.764 })).toBeCloseTo(3178.918, 2);
    expect(haversineM(sky, { lat: -36.831, lng: 174.796 })).toBeCloseTo(3580.001, 2);
  });

  it('gives the same distance in either direction', () => {
    const other = { lat: -36.831, lng: 174.796 };
    expect(haversineM(other, sky)).toBe(haversineM(sky, other));
  });

  it('measures a quarter of the way round the equator', () => {
    expect(haversineM({ lat: 0, lng: 0 }, { lat: 0, lng: 90 })).toBeCloseTo(
      (Math.PI / 2) * EARTH_RADIUS_M,
      3,
    );
  });
});

describe('boundsDiagonalM', () => {
  it('measures from the south-west corner to the north-east corner', () => {
    expect(boundsDiagonalM(auckland)).toBeCloseTo(92045.016, 2);
    expect(boundsDiagonalM(cityCentre)).toBeCloseTo(4878.073, 2);
  });
});

describe('boundsContains', () => {
  const b = cityCentre;

  it('includes points on the edges and corners', () => {
    expect(boundsContains(b, { lat: b.south, lng: b.west })).toBe(true);
    expect(boundsContains(b, { lat: b.north, lng: b.east })).toBe(true);
  });

  it('includes a point inside', () => {
    expect(boundsContains(b, sky)).toBe(true);
  });

  it('excludes points beyond each edge', () => {
    expect(boundsContains(b, { lat: b.north + 0.0001, lng: b.west })).toBe(false);
    expect(boundsContains(b, { lat: b.south - 0.0001, lng: b.west })).toBe(false);
    expect(boundsContains(b, { lat: b.south, lng: b.west - 0.0001 })).toBe(false);
    expect(boundsContains(b, { lat: b.south, lng: b.east + 0.0001 })).toBe(false);
  });
});

describe('boundsCenter', () => {
  it('is the midpoint of the box', () => {
    const center = boundsCenter(cityCentre);
    expect(center.lat).toBeCloseTo(-36.85, 9);
    expect(center.lng).toBeCloseTo(174.765, 9);
    expect(boundsContains(cityCentre, center)).toBe(true);
  });
});
