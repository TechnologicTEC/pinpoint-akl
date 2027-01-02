import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import type { Bounds, LatLng } from '../lib/types';
import { GuessMap } from '../map';
import { Button, cx } from '../ui';

type GuessPanelProps = {
  bounds: Bounds;
  guess: LatLng | null;
  submitting: boolean;
  /** True outside the guessing phase. The map inside stays mounted and keeps its size. */
  hidden: boolean;
  /** In a live match, once the guess is in: what it is waiting for. The pin then stays put. */
  waitingFor?: string;
  buttonTestId?: string;
  buttonRef: Ref<HTMLButtonElement>;
  onGuessChange: (guess: LatLng) => void;
  onSubmit: () => void;
};

// On a wide screen the panel sits in the corner and grows while the pointer or the keyboard is
// in it, or after a tap. It grows as far as the signs at the top, never over them, and lingers
// a moment before it shrinks, so that a slip off its edge does no harm.
const WIDE =
  'md:left-auto md:right-4 md:grid md:grid-cols-[minmax(0,1fr)_auto] ' +
  'md:grid-rows-[minmax(0,1fr)_auto] md:items-center md:gap-x-3 md:gap-y-1.5 ' +
  'md:h-[min(17rem,60dvh)] md:w-80 md:transition-[width,height] md:delay-300 md:duration-200 ' +
  'md:ease-settle';
const WIDE_GROWN =
  '[--grown-w:min(46rem,56vw)] [--grown-h:min(38rem,calc(100dvh-11rem))] ' +
  '[@media(max-height:32rem)]:[--grown-h:calc(100dvh-7rem)] ' +
  'md:hover:h-(--grown-h) md:hover:w-(--grown-w) md:hover:delay-0 ' +
  'md:has-focus-visible:h-(--grown-h) md:has-focus-visible:w-(--grown-w) ' +
  'md:has-focus-visible:delay-0 ' +
  'md:data-open:h-(--grown-h) md:data-open:w-(--grown-w) md:data-open:delay-0';

// On a narrow one only the two buttons stay, and the map is a sheet that opens above them.
const SHEET =
  'max-md:absolute max-md:inset-x-0 max-md:bottom-full max-md:mb-2 max-md:flex max-md:h-[56dvh] ' +
  'max-md:flex-col max-md:gap-1.5 max-md:rounded-card max-md:bg-tide-700 max-md:p-1.5 ' +
  'max-md:transition-[opacity,translate,visibility] max-md:duration-200 ' +
  'max-md:ease-settle md:contents';
const SHEET_CLOSED = 'max-md:invisible max-md:translate-y-6 max-md:opacity-0';

/** The map to guess on and the button that makes the guess. */
export function GuessPanel(props: GuessPanelProps) {
  const { bounds, guess, submitting, hidden, buttonRef, onGuessChange, onSubmit } = props;
  const { waitingFor, buttonTestId = 'guess-button' } = props;
  const waiting = waitingFor !== undefined;
  const sheetId = useId();
  const hintId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Once the guess is in there is nothing more to do on the map.
  if ((hidden || waiting) && open) setOpen(false);

  // A touch outside puts the map away. The view behind it is what the player reached for.
  useEffect(() => {
    if (!open) return;
    const closeFromOutside = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeFromOutside, true);
    return () => document.removeEventListener('pointerdown', closeFromOutside, true);
  }, [open]);

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return;
    setOpen(false);
    toggleRef.current?.focus();
  }

  return (
    <section
      ref={panelRef}
      aria-label="Your guess"
      aria-hidden={hidden || undefined}
      inert={hidden}
      data-open={open || undefined}
      onKeyDown={closeOnEscape}
      className={cx(
        'absolute inset-x-3 bottom-8 rounded-card bg-tide-700 p-1.5 text-sand-50 shadow-raised',
        WIDE,
        WIDE_GROWN,
        hidden && 'invisible',
      )}
    >
      <div id={sheetId} className={cx(SHEET, !open && SHEET_CLOSED)}>
        <div
          className="relative min-h-0 flex-1 overflow-hidden rounded-[0.75rem] border-2 border-sand-50 md:col-span-2 md:h-full"
          onPointerDownCapture={(event) => {
            if (event.pointerType !== 'mouse') setOpen(true);
          }}
        >
          <GuessMap
            bounds={bounds}
            guess={guess}
            onGuessChange={onGuessChange}
            disabled={hidden || submitting || waiting}
          />
        </div>
        <p
          id={hintId}
          aria-live="polite"
          // The button needs the whole row to say what it waits for.
          className={cx('px-2 py-1 text-sm leading-snug font-bold', waiting && 'md:sr-only')}
        >
          {waiting
            ? 'Your pin is locked in.'
            : guess
              ? 'Pin placed. You can still move it.'
              : 'Pin where you think you’re standing.'}
        </p>
      </div>
      <div className="flex gap-1.5 md:contents">
        <Button
          ref={toggleRef}
          variant="secondary"
          aria-expanded={open}
          aria-controls={sheetId}
          onClick={() => setOpen(!open)}
          // What the guess waits for needs the whole row.
          className={cx('flex-1 md:hidden', waiting && 'hidden!')}
        >
          {open ? 'Close map' : 'Open map'}
        </Button>
        <Button
          ref={buttonRef}
          data-testid={buttonTestId}
          aria-describedby={hintId}
          disabled={!guess && !waiting}
          busy={submitting || waiting}
          onClick={onSubmit}
          className={cx(
            'flex-1 disabled:bg-sunken disabled:text-ink-muted disabled:opacity-100!',
            waiting && 'md:col-span-2',
          )}
        >
          {waitingFor ?? 'Guess'}
        </Button>
      </div>
    </section>
  );
}
