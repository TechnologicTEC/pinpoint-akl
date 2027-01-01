import type { Bounds, LatLng } from '../lib/types';

// A position in a box drawn over the bounds: x runs west to east and y north to south,
// both 0..1 from the top-left corner. Linear in degrees, which is all the mock map needs.
export function fractionToLatLng(b: Bounds, x: number, y: number): LatLng {
  return {
    lat: b.north - y * (b.north - b.south),
    lng: b.west + x * (b.east - b.west),
  };
}

export function latLngToFraction(b: Bounds, p: LatLng): { x: number; y: number } {
  return {
    x: (p.lng - b.west) / (b.east - b.west),
    y: (b.north - p.lat) / (b.north - b.south),
  };
}
