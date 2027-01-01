import { useEffect, useRef, useState } from 'react';
import { config } from '../app/config';
import { PanoError, type PanoViewProps } from '../lib/types';
import { loadGoogleMaps } from './googleLoader';
import { panoOptionsFor, SEED_RESOLVE_RADIUS_M } from './panoOptions';

const START_PITCH = 0;
const START_ZOOM = 1; // a 90° field of view

function isZeroResults(error: unknown): boolean {
  const zeroResults = google.maps.StreetViewStatus.ZERO_RESULTS;
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error) return error.code === zeroResults;
  return error instanceof Error && error.message.includes(zeroResults);
}

export function GooglePano({
  target,
  heading = 0,
  movement,
  onReady,
  onError,
  resetSignal,
  onHeadingChange,
}: PanoViewProps) {
  const panoId = 'panoId' in target ? target.panoId : null;
  const lat = 'panoId' in target ? null : target.lat;
  const lng = 'panoId' in target ? null : target.lng;

  const containerRef = useRef<HTMLDivElement>(null);
  const panoramaRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const startRef = useRef<{ pano: string; heading: number } | null>(null);
  const authFailedRef = useRef(false);
  const [loaded, setLoaded] = useState(false);

  // The latest props the long-lived listeners need, so a new callback never reloads the view.
  const latest = useRef({ onReady, onError, onHeadingChange, movement });
  useEffect(() => {
    latest.current = { onReady, onError, onHeadingChange, movement };
  });

  useEffect(() => {
    const previous = window.gm_authFailure;
    window.gm_authFailure = () => {
      authFailedRef.current = true;
      latest.current.onError?.(new PanoError('provider_down'));
      previous?.();
    };
    return () => {
      window.gm_authFailure = previous;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps(config.googleMapsApiKey ?? '').then(
      () => {
        if (!cancelled) setLoaded(true);
      },
      () => {
        if (!cancelled) latest.current.onError?.(new PanoError('provider_down'));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // One panorama for the component's lifetime: each new one is a billable load.
  useEffect(() => {
    if (!loaded || !containerRef.current) return;
    const panorama = new google.maps.StreetViewPanorama(
      containerRef.current,
      panoOptionsFor(latest.current.movement),
    );
    panorama.addListener('pov_changed', () => {
      const turned = panorama.getPov().heading;
      latest.current.onHeadingChange?.(((turned % 360) + 360) % 360);
    });
    panoramaRef.current = panorama;
    return () => {
      google.maps.event.clearInstanceListeners(panorama);
      panoramaRef.current = null;
    };
  }, [loaded]);

  useEffect(() => {
    if (loaded) panoramaRef.current?.setOptions(panoOptionsFor(movement));
  }, [loaded, movement]);

  useEffect(() => {
    const panorama = panoramaRef.current;
    if (!loaded || !panorama) return;
    startRef.current = null;
    // A rejected key stays rejected, whatever a later lookup says.
    if (authFailedRef.current) {
      latest.current.onError?.(new PanoError('provider_down'));
      return;
    }
    let cancelled = false;

    const seed = lat !== null && lng !== null ? { lat, lng } : null;
    const request: google.maps.StreetViewLocationRequest | google.maps.StreetViewPanoRequest = seed
      ? {
          location: seed,
          radius: SEED_RESOLVE_RADIUS_M,
          // Several sources narrow the search to panoramas that match all of them.
          sources: [google.maps.StreetViewSource.GOOGLE, google.maps.StreetViewSource.OUTDOOR],
          preference: google.maps.StreetViewPreference.NEAREST,
        }
      : { pano: panoId };

    new google.maps.StreetViewService().getPanorama(request).then(
      ({ data }) => {
        if (cancelled || authFailedRef.current) return;
        const pano = panoId ?? data.location?.pano;
        const found = data.location?.latLng;
        if (!pano || (seed && !found)) {
          latest.current.onError?.(new PanoError('not_found'));
          return;
        }
        startRef.current = { pano, heading };
        panorama.setPano(pano);
        panorama.setPov({ heading, pitch: START_PITCH });
        panorama.setZoom(START_ZOOM);
        latest.current.onReady?.(seed && found ? { lat: found.lat(), lng: found.lng() } : null);
      },
      (error: unknown) => {
        if (cancelled || authFailedRef.current) return;
        latest.current.onError?.(
          new PanoError(isZeroResults(error) ? 'not_found' : 'provider_down'),
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loaded, panoId, lat, lng, heading]);

  const lastResetRef = useRef(resetSignal);
  useEffect(() => {
    if (lastResetRef.current === resetSignal) return;
    lastResetRef.current = resetSignal;
    const panorama = panoramaRef.current;
    const start = startRef.current;
    if (!panorama || !start) return;
    panorama.setPano(start.pano);
    panorama.setPov({ heading: start.heading, pitch: START_PITCH });
    panorama.setZoom(START_ZOOM);
  }, [resetSignal]);

  const locked = movement === 'nmpz';
  return (
    <div data-testid="google-pano" className="absolute inset-0 bg-neutral-900">
      {/* Google owns this element's children, so nothing else renders inside it. */}
      <div ref={containerRef} className="h-full w-full" inert={locked} />
      {locked && (
        <div data-testid="pano-lock" aria-hidden="true" className="absolute inset-0 touch-none" />
      )}
    </div>
  );
}
