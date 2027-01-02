import { useEffect, useRef, useState } from 'react';
import { useTrail, type Spot } from '../game/useTrail';
import { PanoError, type PanoViewProps } from '../lib/types';

const SKY = 'linear-gradient(to bottom, #0b1f3a 0%, #14506b 40%, #c98f7c 58%, #f3dcc0 63%)';
const WATER = 'linear-gradient(to bottom, #1d6f7d 0%, #0e3447 100%)';
const LAND = 'linear-gradient(to bottom, #13283a 0%, #070f18 100%)';

const VIEW = { heading: 0, pitch: 0, zoom: 1 }; // the sample view never turns

/** The sample street is a row of panoramas, each named by how far along it is. */
function spotAt(step: number): Spot {
  return { pano: String(step), ...VIEW };
}

const START = spotAt(0);

type Signals = Required<
  Pick<PanoViewProps, 'target' | 'resetSignal' | 'undoSignal' | 'markSignal'>
> & {
  street: string;
};

// Stands in for the street-level view when no Google key is configured.
export function MockPano({
  target,
  movement,
  onReady,
  onError,
  resetSignal = 0,
  northSignal = 0,
  undoSignal = 0,
  markSignal = 0,
  onTrailChange,
}: PanoViewProps) {
  const panoId = 'panoId' in target ? target.panoId : null;
  const lat = 'panoId' in target ? null : target.lat;
  const lng = 'panoId' in target ? null : target.lng;

  const callbacks = useRef({ onReady, onError });
  useEffect(() => {
    callbacks.current = { onReady, onError };
  });

  // StrictMode runs effects twice in development, and each target is reported only once.
  const street = JSON.stringify([panoId, lat, lng]);
  const reportedRef = useRef<string | null>(null);
  useEffect(() => {
    if (reportedRef.current === street) return;
    reportedRef.current = street;
    const { onReady, onError } = callbacks.current;
    if (panoId?.startsWith('bad')) onError?.(new PanoError('not_found'));
    else if (panoId?.startsWith('down')) onError?.(new PanoError('provider_down'));
    else onReady?.();
  }, [street, panoId]);

  const canWalk = movement === 'move';
  const [step, setStep] = useState(0);
  const trail = useTrail(onTrailChange);

  const lastRef = useRef<Signals | null>(null);
  useEffect(() => {
    const last = lastRef.current;
    lastRef.current = { street, target, resetSignal, undoSignal, markSignal };
    const show = (spot: Spot | null) => {
      if (spot) setStep(Number(spot.pano));
    };

    const isReset = last?.resetSignal !== resetSignal;
    // As in GooglePano, a new round on the same street comes with another target object.
    if (last?.street !== street || (isReset && last.target !== target)) {
      trail.begin(START.pano);
      show(START);
      return;
    }
    if (isReset) {
      trail.goTo(START, VIEW);
      show(START);
    }
    if (canWalk && last.undoSignal !== undoSignal) show(trail.stepBack());
    if (canWalk && last.markSignal !== markSignal) show(trail.toggleMark(VIEW));
  }, [trail, street, target, canWalk, resetSignal, undoSignal, markSignal]);

  return (
    <div
      data-testid="mock-pano"
      data-target={JSON.stringify(target)}
      data-reset-signal={resetSignal}
      data-north-signal={northSignal}
      data-step={step}
      className="absolute inset-0 overflow-hidden select-none"
      style={{ background: SKY }}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 100 20"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-[38%] h-[14%] w-full"
      >
        <path d="M0 20 L14 17 L34 15 L47 4 L53 4 L66 15 L86 17 L100 20 Z" fill="#0d2b40" />
      </svg>
      <div className="absolute inset-x-0 bottom-[22%] h-[16%]" style={{ background: WATER }} />
      <div className="absolute inset-x-0 bottom-0 h-[22%]" style={{ background: LAND }} />
      {canWalk && (
        <button
          type="button"
          data-testid="mock-walk"
          onClick={() => {
            trail.walkedTo(spotAt(step + 1).pano, VIEW);
            setStep(step + 1);
          }}
          className="absolute top-3/5 left-2/5 min-h-11 -translate-1/2 rounded-control bg-sunken/80 px-4 font-bold text-ink hover:bg-sunken"
        >
          Walk on
        </button>
      )}
      <p className="absolute bottom-3 left-3 rounded bg-sunken/80 px-2 py-1 font-mono text-xs text-ink">
        Sample view · {panoId ?? `${lat}, ${lng}`}
      </p>
    </div>
  );
}
