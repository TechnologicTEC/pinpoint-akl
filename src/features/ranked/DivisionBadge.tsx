import type { Division } from '../../lib/onlineTypes';
import { cx } from '../../ui';
import { DIVISIONS } from './divisions';

/** A division's name on a small road-sign plate, with one more bar lit for each division up. */
export function DivisionBadge({ division, className }: { division: Division; className?: string }) {
  const index = DIVISIONS.findIndex(({ slug }) => slug === division);

  return (
    <span
      className={cx(
        'inline-flex w-fit items-center gap-1.5 rounded-md border-2 border-sand-50 bg-tide-700 px-1.5 pt-0.5 text-sm leading-tight font-extrabold text-sand-50',
        className,
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 19 12" className="-mt-0.5 h-3 shrink-0">
        {DIVISIONS.map(({ slug }, bar) => {
          const lit = bar <= index;
          const height = 4 + bar * 2;
          return (
            <rect
              key={slug}
              data-lit={lit || undefined}
              x={bar * 4}
              y={12 - height}
              width={3}
              height={height}
              className={lit ? 'fill-current' : 'fill-sand-50/30'}
            />
          );
        })}
      </svg>
      {DIVISIONS[index]?.name}
    </span>
  );
}
