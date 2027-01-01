import { cx } from './cx';

export type SegmentedOption<T extends string> = { value: T; label: string };

type SegmentedControlProps<T extends string> = {
  /** Names the control in tests: each segment gets data-testid `<name>-<value>`. */
  name: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  className?: string;
};

/**
 * A short row of mutually exclusive options. Each segment is a button that
 * reports its state with aria-pressed, so every option is a Tab stop and
 * Enter or Space picks it.
 */
export function SegmentedControl<T extends string>({
  name,
  options,
  value,
  onChange,
  className,
  ...aria
}: SegmentedControlProps<T>) {
  return (
    <div
      {...aria}
      role="group"
      className={cx(
        'grid auto-cols-fr grid-flow-col gap-1 rounded-control border border-line bg-sunken p-1',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            data-testid={`${name}-${option.value}`}
            onClick={() => onChange(option.value)}
            className={cx(
              'min-h-10 rounded-md px-2 text-sm font-bold transition-colors duration-150',
              selected
                ? 'bg-selected text-on-selected'
                : 'text-ink-muted hover:bg-surface-raised hover:text-ink',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
