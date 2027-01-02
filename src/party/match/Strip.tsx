import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../../ui';

// So many can share the width of the smallest phone. The names of more would be lost.
const FIT = 4;

type StripProps = {
  label: string;
  /** How many there are in it. */
  count: number;
  children: ReactNode;
};

/**
 * A row of something for each player, over the street. On a phone it scrolls when it is too long,
 * and is then a Tab stop, as there is nothing in it to take the focus. A wide screen has rows enough.
 */
export function Strip({ label, count, children }: StripProps) {
  const ref = useRef<HTMLUListElement>(null);
  const [scrolls, setScrolls] = useState(false);

  // After every render, as what is in it may have grown, and whenever it is given another width.
  const measure = () => setScrolls(ref.current!.scrollWidth > ref.current!.clientWidth);
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  return (
    <ul
      ref={ref}
      role="list"
      aria-label={label}
      tabIndex={scrolls ? 0 : undefined}
      className={cx(
        'flex max-w-full gap-1 overflow-x-auto p-1 text-sm md:flex-wrap md:gap-1.5',
        count <= FIT ? '*:min-w-0' : '*:shrink-0',
      )}
    >
      {children}
    </ul>
  );
}
