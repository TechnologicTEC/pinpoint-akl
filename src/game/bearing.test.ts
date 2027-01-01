import { describe, expect, it } from 'vitest';
import { bearingDeg, compassPoint } from './bearing';

const skyTower = { lat: -36.8485, lng: 174.7622 };

describe('bearingDeg', () => {
  it.each([
    ['north', { lat: -36.7, lng: 174.7622 }, 0],
    ['east', { lat: -36.8485, lng: 174.9 }, 90],
    ['south', { lat: -37, lng: 174.7622 }, 180],
    ['west', { lat: -36.8485, lng: 174.6 }, 270],
  ])('points %s', (_name, to, expected) => {
    expect(bearingDeg(skyTower, to)).toBeCloseTo(expected, 0);
  });

  it('allows for a degree of longitude being shorter than one of latitude', () => {
    // A tenth of a degree each way is about 11.1 km north but only 8.9 km east.
    const to = { lat: skyTower.lat + 0.1, lng: skyTower.lng + 0.1 };
    expect(bearingDeg(skyTower, to)).toBeCloseTo(38.6, 0);
  });
});

describe('compassPoint', () => {
  it.each([
    [0, 'north', 'N'],
    [22, 'north', 'N'],
    [23, 'north-east', 'NE'],
    [90, 'east', 'E'],
    [135, 'south-east', 'SE'],
    [180, 'south', 'S'],
    [225, 'south-west', 'SW'],
    [270, 'west', 'W'],
    [315, 'north-west', 'NW'],
    [338, 'north', 'N'],
    [360, 'north', 'N'],
  ])('names %d degrees %s', (degrees, name, short) => {
    expect(compassPoint(degrees)).toEqual({ name, short });
  });
});
