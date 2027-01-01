import { config } from '../app/config';
import { PanoError, type LatLng } from '../lib/types';
import { lookupPanorama, watchKeyRejection } from './lookup';

export const POOL_VERIFY_RADIUS_M = 25;

type Verifier = (point: LatLng) => Promise<string | null>;

// Stands in for the lookup when no Google key is configured. About one point in ten has nothing.
async function mockVerifier({ lat, lng }: LatLng): Promise<string | null> {
  if (Math.round(lat * 1e6) % 10 === 0) return null;
  return `mock-${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** Runs a lookup that gives up when Google rejects the key: it might otherwise never end. */
function unlessKeyRejected<T>(lookup: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const release = watchKeyRejection(() => {
      release();
      reject(new PanoError('provider_down'));
    });
    lookup().then(resolve, reject).finally(release);
  });
}

// Looking a panorama up is free. Showing one, or a map, is not, so nothing here does.
async function createGoogleVerifier(): Promise<Verifier> {
  try {
    // Loaded on demand so a build without a Google key never fetches the Google loader.
    const { loadGoogleMaps } = await import('./googleLoader');
    await loadGoogleMaps(config.googleMapsApiKey ?? '');
  } catch {
    throw new PanoError('provider_down');
  }

  const service = new google.maps.StreetViewService();
  return async (point) => {
    try {
      return await unlessKeyRejected(() =>
        lookupPanorama(service, point, { radiusM: POOL_VERIFY_RADIUS_M }),
      );
    } catch (error) {
      if (error instanceof PanoError && error.kind === 'not_found') return null;
      throw error;
    }
  };
}

/**
 * Resolves to a function that returns the official panorama ID at a point, or null when there is
 * none. It rejects with PanoError('provider_down') when Street View itself is failing.
 */
export async function createVerifier(): Promise<Verifier> {
  return config.mapsProvider === 'google' ? createGoogleVerifier() : mockVerifier;
}
