import { useEffect, useRef, useState } from 'react';
import { config } from '../app/config';
import { useTrail, type Spot } from '../game/useTrail';
import { PanoError, type PanoViewProps } from '../lib/types';
import { loadGoogleMaps } from './googleLoader';
import { isKeyRejected, lookupPanorama, watchKeyRejection } from './lookup';
import { isKeyBlocked, panoOptionsFor } from './panoOptions';

const START_PITCH = 0;
const START_ZOOM = 1; // a 90° field of view

function startSpot(pano: string, heading: number): Spot {
  return { pano, heading, pitch: START_PITCH, zoom: START_ZOOM };
}

function show(panorama: google.maps.StreetViewPanorama, spot: Spot) {
  panorama.setPano(spot.pano);
  panorama.setPov({ heading: spot.heading, pitch: spot.pitch });
  panorama.setZoom(spot.zoom);
}

function viewOf(panorama: google.maps.StreetViewPanorama) {
  const { heading, pitch } = panorama.getPov();
  return { heading, pitch, zoom: panorama.getZoom() };
}

export function GooglePano({
  target,
  heading = 0,
  movement,
  onReady,
  onError,
  resetSignal,
  northSignal,
  undoSignal,
  markSignal,
  onHeadingChange,
  onTrailChange,
}: PanoViewProps) {
  const panoId = 'panoId' in target ? target.panoId : null;
  const lat = 'panoId' in target ? null : target.lat;
  const lng = 'panoId' in target ? null : target.lng;

  const containerRef = useRef<HTMLDivElement>(null);
  const panoramaRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const startPanoRef = useRef<string | null>(null); // null until the target is showing
  const [loaded, setLoaded] = useState(false);
  const trail = useTrail(onTrailChange);

  // The latest props the long-lived listeners need, so a new callback never reloads the view.
  const latest = useRef({ onReady, onError, onHeadingChange, movement, heading });
  useEffect(() => {
    latest.current = { onReady, onError, onHeadingChange, movement, heading };
  });

  useEffect(
    () => watchKeyRejection(() => latest.current.onError?.(new PanoError('provider_down'))),
    [],
  );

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

  // Blocked keys are stopped on their way down, before any listener of Google's sees them.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const swallowBlockedKey = (event: KeyboardEvent) => {
      if (!isKeyBlocked(latest.current.movement, event.key)) return;
      event.stopImmediatePropagation();
      // An arrow would otherwise scroll the page. Shortcuts such as Ctrl+S keep working.
      if (event.key.startsWith('Arrow')) event.preventDefault();
    };
    container.addEventListener('keydown', swallowBlockedKey, true);
    return () => container.removeEventListener('keydown', swallowBlockedKey, true);
  }, []);

  // One panorama for the component's lifetime: each new one is a billable load.
  useEffect(() => {
    if (!loaded || !containerRef.current || isKeyRejected()) return;
    const panorama = new google.maps.StreetViewPanorama(
      containerRef.current,
      panoOptionsFor(latest.current.movement),
    );
    panorama.addListener('pov_changed', () => {
      const turned = panorama.getPov().heading;
      latest.current.onHeadingChange?.(((turned % 360) + 360) % 360);
    });
    // The trail is told of a change made here before it is made, and so takes no notice of it.
    panorama.addListener('pano_changed', () =>
      trail.walkedTo(panorama.getPano(), viewOf(panorama)),
    );
    panoramaRef.current = panorama;
    return () => {
      google.maps.event.clearInstanceListeners(panorama);
      panoramaRef.current = null;
    };
  }, [loaded, trail]);

  useEffect(() => {
    if (loaded) panoramaRef.current?.setOptions(panoOptionsFor(movement));
  }, [loaded, movement]);

  useEffect(() => {
    if (!loaded) return;
    startPanoRef.current = null;
    trail.begin(null);
    if (isKeyRejected()) {
      latest.current.onError?.(new PanoError('provider_down'));
      return;
    }
    const panorama = panoramaRef.current;
    if (!panorama) return;
    let cancelled = false;

    const wanted = lat !== null && lng !== null ? { lat, lng } : { panoId: panoId! };
    lookupPanorama(new google.maps.StreetViewService(), wanted).then(
      (pano) => {
        if (cancelled || isKeyRejected()) return;
        startPanoRef.current = pano;
        trail.begin(pano);
        show(panorama, startSpot(pano, latest.current.heading));
        latest.current.onReady?.();
      },
      (error: PanoError) => {
        // The player has already been told about a rejected key.
        if (cancelled || isKeyRejected()) return;
        latest.current.onError?.(error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loaded, panoId, lat, lng, trail]);

  // A new heading for the panorama that is showing. One still being looked up starts with it.
  useEffect(() => {
    if (startPanoRef.current === null) return;
    panoramaRef.current?.setPov({ heading, pitch: START_PITCH });
  }, [heading]);

  const lastResetRef = useRef({ resetSignal, target });
  useEffect(() => {
    const last = lastResetRef.current;
    lastResetRef.current = { resetSignal, target };
    if (last.resetSignal === resetSignal) return;
    const panorama = panoramaRef.current;
    if (!panorama || startPanoRef.current === null) return;
    const start = startSpot(startPanoRef.current, latest.current.heading);
    // A new round can open on the street already showing. What tells it from a player who goes
    // back to the start is that its target is another object.
    if (last.target === target) trail.goTo(start, viewOf(panorama));
    else trail.begin(start.pano);
    show(panorama, start);
  }, [resetSignal, target, trail]);

  const lastNorthRef = useRef(northSignal);
  useEffect(() => {
    if (lastNorthRef.current === northSignal) return;
    lastNorthRef.current = northSignal;
    const panorama = panoramaRef.current;
    if (!panorama || startPanoRef.current === null) return;
    panorama.setPov({ heading: 0, pitch: panorama.getPov().pitch });
  }, [northSignal]);

  const lastUndoRef = useRef(undoSignal);
  useEffect(() => {
    if (lastUndoRef.current === undoSignal) return;
    lastUndoRef.current = undoSignal;
    const panorama = panoramaRef.current;
    if (!panorama || latest.current.movement !== 'move') return;
    const spot = trail.stepBack();
    if (spot) show(panorama, spot);
  }, [undoSignal, trail]);

  const lastMarkRef = useRef(markSignal);
  useEffect(() => {
    if (lastMarkRef.current === markSignal) return;
    lastMarkRef.current = markSignal;
    const panorama = panoramaRef.current;
    if (!panorama || latest.current.movement !== 'move') return;
    const spot = trail.toggleMark(viewOf(panorama));
    if (spot) show(panorama, spot);
  }, [markSignal, trail]);

  const locked = movement === 'nmpz';
  return (
    <div data-testid="google-pano" className="absolute inset-0 bg-page">
      {/* Google owns this element's children, so nothing else renders inside it. */}
      <div ref={containerRef} className="h-full w-full" inert={locked} />
      {locked && (
        <div data-testid="pano-lock" aria-hidden="true" className="absolute inset-0 touch-none" />
      )}
    </div>
  );
}
