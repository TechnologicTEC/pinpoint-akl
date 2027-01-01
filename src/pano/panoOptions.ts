import type { Movement } from '../lib/types';

// The keys that move Google's panorama to the next one. The others turn and zoom it.
const WALK_KEYS: readonly string[] = ['arrowup', 'arrowdown', 'w', 's'];

/** True when a key must not reach the panorama. */
export function isKeyBlocked(movement: Movement, key: string): boolean {
  if (movement === 'nomove') return WALK_KEYS.includes(key.toLowerCase());
  return movement === 'nmpz';
}

export function panoOptionsFor(movement: Movement): google.maps.StreetViewPanoramaOptions {
  const canWalk = movement === 'move';
  return {
    disableDefaultUI: true,
    showRoadLabels: false,
    addressControl: false,
    fullscreenControl: false,
    motionTracking: false,
    motionTrackingControl: false,
    linksControl: canWalk,
    clickToGo: canWalk,
    scrollwheel: movement !== 'nmpz',
  };
}
