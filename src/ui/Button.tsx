import type { ComponentProps, MouseEvent } from 'react';
import { cx } from './cx';

type ButtonProps = ComponentProps<'button'> & {
  /** `primary` is the one main action on a screen; `secondary` is everything else. */
  variant?: 'primary' | 'secondary';
  size?: 'md' | 'lg';
  /** Work is under way: the button keeps focus, shows a spinner and ignores presses. */
  busy?: boolean;
};

const BASE =
  'inline-flex select-none items-center justify-center gap-2.5 rounded-control font-bold ' +
  'transition-colors duration-150 enabled:active:translate-y-px ' +
  'disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress';

const VARIANTS = {
  primary:
    'bg-accent text-on-accent enabled:hover:bg-accent-hover enabled:active:bg-accent-pressed',
  secondary:
    'border border-line-strong bg-surface-raised text-ink enabled:hover:bg-line enabled:active:bg-line',
};

const SIZES = {
  md: 'min-h-11 px-5 text-base',
  lg: 'min-h-14 px-7 text-lg',
};

export function Button({
  variant = 'primary',
  size = 'md',
  busy = false,
  type = 'button',
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      {...rest}
      {...(busy && { 'aria-busy': true, 'aria-disabled': true })}
      type={type}
      className={cx(BASE, VARIANTS[variant], SIZES[size], className)}
      onClick={handleClick}
    >
      {busy && (
        <span
          aria-hidden="true"
          className="size-[1em] shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      )}
      {children}
    </button>
  );
}
