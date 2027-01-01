import { cx } from './cx';

/** The mark: a pin landing on the harbour, with one ripple. Decorative; sized by its height. */
export function PinMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 36"
      fill="none"
      className={cx('aspect-[28/36] shrink-0', className)}
    >
      <ellipse cx="14" cy="30.5" rx="11" ry="3.5" className="stroke-selected" strokeWidth="2" />
      <path
        d="M14 30.5C14 30.5 5 19.8 5 11.5a9 9 0 0118 0c0 8.3-9 19-9 19z"
        className="fill-accent"
      />
      <circle cx="14" cy="11.5" r="3.4" className="fill-on-accent" />
    </svg>
  );
}

/**
 * The name as it is always written: "Pinpoint" with "AKL" on a road-sign plate.
 * It takes its size and colour from the text around it. Read aloud as "Pinpoint AKL".
 */
export function Wordmark({ mark = true, className }: { mark?: boolean; className?: string }) {
  return (
    <span className={cx('font-[850] tracking-[-0.03em]', className)}>
      {mark && <PinMark className="mr-[0.32em] inline-block h-[1.3em] align-[-0.28em]" />}
      Pinpoint{' '}
      <span className="inline-block rounded-[0.2em] border-[0.06em] border-sand-50 bg-tide-700 px-[0.22em] pt-[0.1em] text-[0.86em] leading-none tracking-normal text-sand-50">
        AKL
      </span>
    </span>
  );
}
