import { useEffect, useRef } from 'react';
import { PanoError, type PanoViewProps } from '../lib/types';

const SKY = 'linear-gradient(to bottom, #0b1f3a 0%, #14506b 40%, #c98f7c 58%, #f3dcc0 63%)';
const WATER = 'linear-gradient(to bottom, #1d6f7d 0%, #0e3447 100%)';
const LAND = 'linear-gradient(to bottom, #13283a 0%, #070f18 100%)';

// Stands in for the street-level view when no Google key is configured.
export function MockPano({
  target,
  onReady,
  onError,
  resetSignal = 0,
  northSignal = 0,
}: PanoViewProps) {
  const panoId = 'panoId' in target ? target.panoId : null;
  const lat = 'panoId' in target ? null : target.lat;
  const lng = 'panoId' in target ? null : target.lng;

  const callbacks = useRef({ onReady, onError });
  useEffect(() => {
    callbacks.current = { onReady, onError };
  });

  // StrictMode runs effects twice in development, and each target is reported only once.
  const reportedRef = useRef<string | null>(null);
  useEffect(() => {
    const key = JSON.stringify([panoId, lat, lng]);
    if (reportedRef.current === key) return;
    reportedRef.current = key;
    const { onReady, onError } = callbacks.current;
    if (panoId?.startsWith('bad')) onError?.(new PanoError('not_found'));
    else if (panoId?.startsWith('down')) onError?.(new PanoError('provider_down'));
    else onReady?.();
  }, [panoId, lat, lng]);

  return (
    <div
      data-testid="mock-pano"
      data-target={JSON.stringify(target)}
      data-reset-signal={resetSignal}
      data-north-signal={northSignal}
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
      <p className="absolute bottom-3 left-3 rounded bg-black/50 px-2 py-1 font-mono text-xs text-white/90">
        Sample view · {panoId ?? `${lat}, ${lng}`}
      </p>
    </div>
  );
}
