import type { LatLng } from '../lib/types';

const POINTS = [
  { name: 'north', short: 'N' },
  { name: 'north-east', short: 'NE' },
  { name: 'east', short: 'E' },
  { name: 'south-east', short: 'SE' },
  { name: 'south', short: 'S' },
  { name: 'south-west', short: 'SW' },
  { name: 'west', short: 'W' },
  { name: 'north-west', short: 'NW' },
] as const;

const DEGREES_PER_POINT = 360 / POINTS.length;

/** The compass point nearest to a heading of 0 to 360 degrees clockwise from north. */
export function compassPoint(degrees: number): (typeof POINTS)[number] {
  return POINTS[Math.round(degrees / DEGREES_PER_POINT) % POINTS.length];
}

/** The direction to set off in to go straight from one place to another: 0 to 360 degrees. */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const fromLat = radians(from.lat);
  const toLat = radians(to.lat);
  const lngChange = radians(to.lng - from.lng);
  const east = Math.sin(lngChange) * Math.cos(toLat);
  const north =
    Math.cos(fromLat) * Math.sin(toLat) - Math.sin(fromLat) * Math.cos(toLat) * Math.cos(lngChange);
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
}
