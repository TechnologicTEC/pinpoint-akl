import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { PanoTarget, PanoTrail, RoundInfo } from '../lib/types';

type View = {
  round: RoundInfo | null;
  heading: number;
  resetSignal: number;
  northSignal: number;
  undoSignal: number;
  markSignal: number;
  trail: PanoTrail;
};
type Report = { round: RoundInfo; error: Error | null };

const NO_TRAIL: PanoTrail = { canUndo: false, marked: false };

function sameTarget(a: PanoTarget, b: PanoTarget): boolean {
  if ('panoId' in a || 'panoId' in b) {
    return 'panoId' in a && 'panoId' in b && a.panoId === b.panoId;
  }
  return a.lat === b.lat && a.lng === b.lng;
}

/**
 * Drives the one panorama the screen keeps. `round` is the round being guessed, or null between
 * rounds, when the panorama stays on the last one.
 */
export function useStreetView(
  round: RoundInfo | null,
  { onReady, onError }: { onReady: () => void; onError: (error: Error) => void },
) {
  const [view, setView] = useState<View>({
    round: null,
    heading: 0,
    resetSignal: 0,
    northSignal: 0,
    undoSignal: 0,
    markSignal: 0,
    trail: NO_TRAIL,
  });
  if (round && round !== view.round) {
    // The reset matters when the new round is on the street already showing: see below.
    setView({
      ...view,
      round,
      heading: round.heading,
      resetSignal: view.resetSignal + 1,
      trail: NO_TRAIL,
    });
  }

  const lastReport = useRef<Report | null>(null);
  function report(error: Error | null) {
    if (view.round) lastReport.current = { round: view.round, error };
    if (error) onError(error);
    else onReady();
  }

  // PanoView reports on a target once. A new game can open on the street the last one ended on,
  // and then no report would come, so the last one is given again. PanoView's own effects run
  // before this one, so a report it has just made for this round is already in.
  const repeatReport = useEffectEvent((current: RoundInfo) => {
    const last = lastReport.current;
    if (!last || last.round === current) return;
    lastReport.current = null;
    if (sameTarget(last.round.target, current.target)) report(last.error);
  });
  useEffect(() => {
    if (round) repeatReport(round);
  }, [round]);

  return {
    /** The round the panorama is on. */
    round: view.round,
    /** Where the player is facing, in whole degrees clockwise from north. */
    heading: view.heading,
    resetSignal: view.resetSignal,
    northSignal: view.northSignal,
    undoSignal: view.undoSignal,
    markSignal: view.markSignal,
    /** Whether there is a step to take back and a spot marked. */
    trail: view.trail,
    onReady: () => report(null),
    onError: (error: Error) => report(error),
    onHeadingChange: (heading: number) =>
      setView((last) => {
        const rounded = Math.round(heading) % 360;
        return rounded === last.heading ? last : { ...last, heading: rounded };
      }),
    onTrailChange: (trail: PanoTrail) => setView((last) => ({ ...last, trail })),
    returnToStart: () => setView((last) => ({ ...last, resetSignal: last.resetSignal + 1 })),
    faceNorth: () => setView((last) => ({ ...last, northSignal: last.northSignal + 1 })),
    stepBack: () => setView((last) => ({ ...last, undoSignal: last.undoSignal + 1 })),
    /** Marks the spot, or goes back to the one marked. */
    toggleMark: () => setView((last) => ({ ...last, markSignal: last.markSignal + 1 })),
  };
}
