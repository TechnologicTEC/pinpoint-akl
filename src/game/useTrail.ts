import { useEffect, useState } from 'react';
import type { PanoTrail } from '../lib/types';

const MAX_STEPS = 200;

/** Which way the player is looking, and how closely. */
type View = { heading: number; pitch: number; zoom: number };

/** A view from one panorama. */
export type Spot = View & { pano: string };

function isSameSpot(a: Spot, b: Spot): boolean {
  return a.pano === b.pano && a.heading === b.heading && a.pitch === b.pitch && a.zoom === b.zoom;
}

/**
 * Where the player has been since the street began, and the spot they marked. It only keeps
 * count: whoever holds it shows the spot that it gives back.
 */
function createTrail() {
  let onChange: ((trail: PanoTrail) => void) | undefined;
  let here: string | null = null; // the panorama showing, or null until the street is
  let steps: Spot[] = [];
  let mark: Spot | null = null;
  let told: PanoTrail = { canUndo: false, marked: false };

  function tell() {
    const now = { canUndo: steps.length > 0, marked: mark !== null };
    if (now.canUndo === told.canUndo && now.marked === told.marked) return;
    told = now;
    onChange?.(now);
  }

  function moveTo(pano: string, left: Spot) {
    steps = [...steps, left].slice(-MAX_STEPS);
    here = pano;
    tell();
  }

  return {
    /** Who to tell when there comes to be a step to take back or a mark, or no longer is. */
    listen(listener: typeof onChange) {
      onChange = listener;
    },

    /** A new street, on its first panorama, or on none while that is being found. */
    begin(pano: string | null) {
      here = pano;
      steps = [];
      mark = null;
      tell();
    },

    /**
     * The view is on `pano` now, and `view` is the last the player had of the one before. This
     * may be called for every change of panorama: one made through the methods below is known.
     */
    walkedTo(pano: string, view: View) {
      if (here !== null && pano !== here) moveTo(pano, { pano: here, ...view });
    },

    /** The player is taken to `spot`, which they may step back from, from `view`. */
    goTo(spot: Spot, view: View) {
      if (here === null) return;
      const left = { pano: here, ...view };
      if (!isSameSpot(spot, left)) moveTo(spot.pano, left);
    },

    /** Takes the last move back. Gives the spot to show, or null when there is none. */
    stepBack(): Spot | null {
      const spot = steps.at(-1) ?? null;
      if (spot) {
        steps = steps.slice(0, -1);
        here = spot.pano;
        tell();
      }
      return spot;
    },

    /** Marks `view`; or lifts the mark there is, and gives the spot to show. */
    toggleMark(view: View): Spot | null {
      if (here === null) return null;
      const left = { pano: here, ...view };
      const spot = mark;
      mark = spot ? null : left;
      if (spot && !isSameSpot(spot, left)) moveTo(spot.pano, left);
      else tell();
      return spot;
    },
  };
}

/** The trail of the one panorama a component keeps. It stays the same object throughout. */
export function useTrail(onChange: ((trail: PanoTrail) => void) | undefined) {
  const [trail] = useState(createTrail);
  useEffect(() => trail.listen(onChange), [trail, onChange]);
  return trail;
}
