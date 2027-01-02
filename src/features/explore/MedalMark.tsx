import type { Medal } from '../../lib/types';
import { cx } from '../../ui';
import { MEDAL_FILLS, MEDAL_NAMES } from './medals';

/** A medal as the map shows it: its colour and its letter. The word goes beside it. */
export function MedalMark({ medal, className }: { medal: Medal; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex size-6 shrink-0 items-center justify-center rounded-full text-sm leading-none font-black text-on-selected',
        className,
      )}
      style={{ background: MEDAL_FILLS[medal] }}
    >
      {MEDAL_NAMES[medal][0]}
    </span>
  );
}
