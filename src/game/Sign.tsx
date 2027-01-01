import type { ReactNode } from 'react';
import { cx } from '../ui';

/** A road sign: a plate with the painted line just inside its edge. `className` lays out its content. */
export function Sign({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="rounded-control bg-tide-700 p-1 text-sand-50 shadow-raised">
      <div className={cx('rounded-md border-2 border-sand-50', className)}>{children}</div>
    </div>
  );
}

/** The pair of posts a sign hangs from or stands on. `className` sets how long and far apart. */
export function Posts({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cx('mx-auto flex justify-between', className)}>
      <span className="w-1.5 bg-line-strong" />
      <span className="w-1.5 bg-line-strong" />
    </div>
  );
}
