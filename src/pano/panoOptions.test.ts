import { describe, expect, it } from 'vitest';
import type { Movement } from '../lib/types';
import { panoOptionsFor, SEED_RESOLVE_RADIUS_M } from './panoOptions';

describe('panoOptionsFor', () => {
  it.each<Movement>(['move', 'nomove', 'nmpz'])('hides every built-in control for %s', (movement) => {
    expect(panoOptionsFor(movement)).toMatchObject({
      disableDefaultUI: true,
      showRoadLabels: false,
      addressControl: false,
      fullscreenControl: false,
      motionTracking: false,
      motionTrackingControl: false,
    });
  });

  it('allows walking, panning and zooming in move', () => {
    expect(panoOptionsFor('move')).toMatchObject({
      linksControl: true,
      clickToGo: true,
      scrollwheel: true,
    });
  });

  it('stops walking but keeps zoom in nomove', () => {
    expect(panoOptionsFor('nomove')).toMatchObject({
      linksControl: false,
      clickToGo: false,
      scrollwheel: true,
    });
  });

  it('stops walking and zooming in nmpz', () => {
    expect(panoOptionsFor('nmpz')).toMatchObject({
      linksControl: false,
      clickToGo: false,
      scrollwheel: false,
    });
  });
});

describe('SEED_RESOLVE_RADIUS_M', () => {
  it('is 250 metres', () => {
    expect(SEED_RESOLVE_RADIUS_M).toBe(250);
  });
});
