import { PanoError, type PanoTarget } from '../lib/types';

export const SEED_RESOLVE_RADIUS_M = 50;
export const LOOKUP_RETRIES = 2;

const RETRY_DELAY_MS = 400;

type AuthFailureHandler = () => void;

// Google reports a rejected key once per page, and its methods do nothing from then on.
let keyRejected = false;

// Handlers whose watcher has gone, each with the handler it replaced.
const released = new WeakMap<AuthFailureHandler, AuthFailureHandler | undefined>();

export function isKeyRejected(): boolean {
  return keyRejected;
}

/**
 * Calls `onRejected` when Google rejects the key. Any handler already installed still runs.
 * Returns a function that stops watching.
 */
export function watchKeyRejection(onRejected: () => void): () => void {
  const previous = window.gm_authFailure;
  let watching = true;
  const handler = () => {
    keyRejected = true;
    if (watching) onRejected();
    previous?.();
  };
  window.gm_authFailure = handler;

  return () => {
    watching = false;
    released.set(handler, previous);
    // A handler installed after this one stays, and may still call this one. Otherwise go back
    // to the latest handler that is still in use.
    let current = window.gm_authFailure;
    while (current && released.has(current)) current = released.get(current);
    window.gm_authFailure = current;
  };
}

/** True for Google's own street imagery, as opposed to photo spheres and indoor scenes. */
export function isOfficialPanorama(data: google.maps.StreetViewPanoramaData): boolean {
  return Boolean(data.copyright?.includes('Google') && data.links?.length);
}

function requestFor(
  target: PanoTarget,
  radiusM: number,
): google.maps.StreetViewLocationRequest | google.maps.StreetViewPanoRequest {
  if ('panoId' in target) return { pano: target.panoId };
  return {
    location: { lat: target.lat, lng: target.lng },
    radius: radiusM,
    sources: [google.maps.StreetViewSource.GOOGLE, google.maps.StreetViewSource.OUTDOOR],
    preference: google.maps.StreetViewPreference.NEAREST,
  };
}

function hasStatus(error: unknown, status: google.maps.StreetViewStatus): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error) return error.code === status;
  return error instanceof Error && error.message.includes(status);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * The ID of the official panorama for a target: for a position, the nearest within `radiusM`.
 * Rejects with a PanoError.
 */
export async function lookupPanorama(
  service: google.maps.StreetViewService,
  target: PanoTarget,
  {
    retryDelayMs = RETRY_DELAY_MS,
    radiusM = SEED_RESOLVE_RADIUS_M,
  }: { retryDelayMs?: number; radiusM?: number } = {},
): Promise<string> {
  const { UNKNOWN_ERROR, ZERO_RESULTS } = google.maps.StreetViewStatus;
  const request = requestFor(target, radiusM);

  for (let attempt = 0; ; attempt += 1) {
    if (keyRejected) throw new PanoError('provider_down');
    try {
      const { data } = await service.getPanorama(request);
      const pano = data.location?.pano;
      if (!pano || !isOfficialPanorama(data)) throw new PanoError('not_found');
      return pano;
    } catch (error) {
      if (error instanceof PanoError) throw error;
      if (hasStatus(error, ZERO_RESULTS)) throw new PanoError('not_found');
      // An unknown error is also what a brief network failure looks like.
      if (!hasStatus(error, UNKNOWN_ERROR) || attempt === LOOKUP_RETRIES) {
        throw new PanoError('provider_down');
      }
    }
    await wait(retryDelayMs * 2 ** attempt);
  }
}
