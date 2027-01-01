import type { ComponentProps } from 'react';
import { cx } from './cx';

/** A native select in the product's clothes. `className` styles the wrapper. */
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <span className={cx('relative block', className)}>
      <select
        {...rest}
        className="min-h-11 w-full appearance-none rounded-control border border-line-strong bg-sunken py-2 pr-11 pl-4 font-bold text-ink"
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-ink-muted"
      >
        <path
          d="M3.5 6l4.5 4.5L12.5 6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
