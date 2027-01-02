import { describe, expect, it } from 'vitest';
import { lookAt, MAX_ZOOM, moveBy, viewBoxOf, WHOLE_MAP, zoomTo } from './mapView';
import { MAP_SIZE } from './suburbShapes';

const { width, height } = MAP_SIZE;

describe('the part of the map in view', () => {
  it('starts as all of it', () => {
    expect(viewBoxOf(WHOLE_MAP)).toBe(`0 0 ${width} ${height}`);
  });

  it('zooms about its middle', () => {
    expect(viewBoxOf(zoomTo(WHOLE_MAP, 2))).toBe(
      `${width / 4} ${height / 4} ${width / 2} ${height / 2}`,
    );
  });

  it('zooms no further out than the whole map and no further in than the limit', () => {
    expect(zoomTo(WHOLE_MAP, 0.5)).toEqual(WHOLE_MAP);
    expect(zoomTo(WHOLE_MAP, 1000).zoom).toBe(MAX_ZOOM);
  });

  it('stops at the edges of the picture', () => {
    const close = zoomTo(WHOLE_MAP, 2);
    expect(viewBoxOf(moveBy(close, -9999, -9999))).toBe(`0 0 ${width / 2} ${height / 2}`);
    expect(viewBoxOf(moveBy(close, 9999, 9999))).toBe(
      `${width / 2} ${height / 2} ${width / 2} ${height / 2}`,
    );
    expect(moveBy(WHOLE_MAP, 50, 50)).toEqual(WHOLE_MAP);
  });

  it('goes back inside the edges when it zooms out', () => {
    const corner = moveBy(zoomTo(WHOLE_MAP, 4), -9999, -9999);
    expect(zoomTo(corner, 1)).toEqual(WHOLE_MAP);
  });

  it('looks at a place from close up, or closer if it already was', () => {
    const at = { x: width / 2, y: height / 2 };
    expect(lookAt(WHOLE_MAP, at)).toEqual({ ...at, zoom: 4 });
    expect(lookAt(zoomTo(WHOLE_MAP, 8), at).zoom).toBe(8);
  });
});
