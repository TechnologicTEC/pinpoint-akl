import type { Movement } from '../lib/types';

// Seed coordinates are approximate, so the search for a panorama around one is generous.
export const SEED_RESOLVE_RADIUS_M = 250;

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
