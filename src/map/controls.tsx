// What we draw over a map for a player at the keyboard.

const TICKS = 'M 0 -18 V -7 M 0 7 V 18 M -18 0 H -7 M 7 0 H 18';

/** Marks the point a button or a key will use, by default the middle of the map. */
export function Crosshair({ at = { x: 0.5, y: 0.5 } }: { at?: { x: number; y: number } }) {
  return (
    <svg
      data-testid="map-crosshair"
      aria-hidden="true"
      viewBox="-20 -20 40 40"
      className="pointer-events-none absolute z-10 size-10 -translate-x-1/2 -translate-y-1/2"
      style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
    >
      {/* A pale edge under a dark line, so it shows on any map. */}
      <path d={TICKS} className="stroke-sand-50" strokeWidth="5" strokeLinecap="round" />
      <path d={TICKS} className="stroke-sunken" strokeWidth="2" strokeLinecap="round" />
      <circle r="2.5" className="fill-sunken stroke-sand-50" strokeWidth="1.5" />
    </svg>
  );
}

type CentreButtonProps = { label: string; disabled: boolean; onClick: () => void };

// Out of sight until it has the focus, so it never covers the map for a player with a pointer.
// While disabled it stays focusable, so the focus is not lost, and its owner ignores the press.
export function CentreButton({ label, disabled, onClick }: CentreButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={disabled}
      onClick={onClick}
      className="absolute top-2 left-2 z-10 rounded-control bg-surface px-4 text-sm font-bold text-ink not-focus:sr-only focus:min-h-11 aria-disabled:cursor-default aria-disabled:text-ink-muted"
    >
      {label}
    </button>
  );
}
