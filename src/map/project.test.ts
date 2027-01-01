import { describe, expect, it } from 'vitest';
import { fractionToLatLng, latLngToFraction } from './project';

const b = { south: -37, west: 174, north: -36, east: 175 };

describe('fractionToLatLng', () => {
  it('maps the top-left corner to the north-west corner', () => {
    expect(fractionToLatLng(b, 0, 0)).toEqual({ lat: -36, lng: 174 });
  });

  it('maps the bottom-right corner to the south-east corner', () => {
    expect(fractionToLatLng(b, 1, 1)).toEqual({ lat: -37, lng: 175 });
  });

  it('maps the middle to the centre of the bounds', () => {
    expect(fractionToLatLng(b, 0.5, 0.5)).toEqual({ lat: -36.5, lng: 174.5 });
  });

  it('is linear on each axis', () => {
    const wide = { south: -40, west: 170, north: -36, east: 180 };
    expect(fractionToLatLng(wide, 0.25, 0.75)).toEqual({ lat: -39, lng: 172.5 });
  });
});

describe('latLngToFraction', () => {
  it('maps the corners of the bounds back to the corners of the box', () => {
    expect(latLngToFraction(b, { lat: -36, lng: 174 })).toEqual({ x: 0, y: 0 });
    expect(latLngToFraction(b, { lat: -37, lng: 175 })).toEqual({ x: 1, y: 1 });
  });

  it('round-trips a fraction through a position', () => {
    const { x, y } = latLngToFraction(b, fractionToLatLng(b, 0.2, 0.7));
    expect(Math.abs(x - 0.2)).toBeLessThan(1e-9);
    expect(Math.abs(y - 0.7)).toBeLessThan(1e-9);
  });

  it('round-trips a position through a fraction', () => {
    const position = { lat: -36.8485, lng: 174.7633 };
    const { x, y } = latLngToFraction(b, position);
    const back = fractionToLatLng(b, x, y);
    expect(Math.abs(back.lat - position.lat)).toBeLessThan(1e-9);
    expect(Math.abs(back.lng - position.lng)).toBeLessThan(1e-9);
  });

  it('places a position outside the bounds outside 0..1', () => {
    expect(latLngToFraction(b, { lat: -35.5, lng: 175.5 })).toEqual({ x: 1.5, y: -0.5 });
  });
});
