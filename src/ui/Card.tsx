import type { HTMLAttributes } from 'react';
import { cx } from './cx';

type CardProps = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'article' | 'aside' | 'li';
};

/** A panel that groups related content. Add `shadow-raised` when it sits over a photograph. */
export function Card({ as: Tag = 'div', className, ...rest }: CardProps) {
  return (
    <Tag
      {...rest}
      className={cx('rounded-card border border-line bg-surface p-5 sm:p-6', className)}
    />
  );
}
