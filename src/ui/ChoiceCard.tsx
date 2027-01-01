import type { ComponentProps } from 'react';
import { cx } from './cx';

type ChoiceCardProps = Omit<ComponentProps<'button'>, 'type' | 'aria-pressed'> & {
  selected: boolean;
};

/**
 * A card the player picks from a set. The choice is announced with aria-pressed
 * and shown with a tick and a heavier outline, not by colour alone.
 * Children sit inside a button, so they must be phrasing content (spans).
 */
export function ChoiceCard({ selected, className, children, ...rest }: ChoiceCardProps) {
  return (
    <button
      {...rest}
      type="button"
      aria-pressed={selected}
      className={cx(
        'flex w-full items-start gap-3 rounded-card border p-4 text-left transition-colors duration-150',
        selected
          ? 'border-selected bg-surface-selected ring-1 ring-selected ring-inset'
          : 'border-line bg-surface hover:border-line-strong hover:bg-surface-raised',
        className,
      )}
    >
      <span className="block min-w-0 flex-1">{children}</span>
      <span
        aria-hidden="true"
        className={cx(
          'grid size-6 shrink-0 place-items-center rounded-full border-2',
          selected ? 'border-selected bg-selected text-on-selected' : 'border-line-strong',
        )}
      >
        {selected && (
          <svg viewBox="0 0 16 16" className="size-3.5" fill="none">
            <path
              d="M3.5 8.5l3 3 6-7"
              stroke="currentColor"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
    </button>
  );
}
