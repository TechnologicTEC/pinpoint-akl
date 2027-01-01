import { describe, expect, it } from 'vitest';
import type { Movement } from '../lib/types';
import { isKeyBlocked, panoOptionsFor } from './panoOptions';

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

describe('isKeyBlocked', () => {
  const walking = ['ArrowUp', 'ArrowDown', 'w', 'W', 's', 'S'];
  const others = ['ArrowLeft', 'ArrowRight', 'a', 'A', 'd', 'D', '+', '-', 'Tab', 'r', 'n'];

  it('blocks nothing in move', () => {
    expect([...walking, ...others].filter((key) => isKeyBlocked('move', key))).toEqual([]);
  });

  it('blocks only the keys that walk in nomove', () => {
    expect([...walking, ...others].filter((key) => isKeyBlocked('nomove', key))).toEqual(walking);
  });

  it('blocks every key in nmpz', () => {
    expect([...walking, ...others].every((key) => isKeyBlocked('nmpz', key))).toBe(true);
  });
});
