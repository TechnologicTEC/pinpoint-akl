import type { HTMLAttributes } from 'react';
import { cx } from './cx';

/** Something went wrong. Rendered with role="alert", so it is announced as it appears. */
export function Alert({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      role="alert"
      className={cx(
        'flex items-start gap-3 rounded-control border border-danger/50 bg-accent/15 px-4 py-3 text-ink',
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="mt-0.5 size-5 shrink-0 text-danger"
      >
        <path
          d="M10 3.2l7.2 12.6H2.8L10 3.2z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M10 8.4v3.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="10" cy="13.9" r="1" fill="currentColor" />
      </svg>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
