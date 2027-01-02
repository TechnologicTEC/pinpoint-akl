import {
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import { cx } from '../ui';
import { Posts } from './Sign';

type RoadsideProps = Omit<HTMLAttributes<HTMLElement>, 'className'> & {
  heading?: ReactNode;
  sign: ReactNode;
  /** What else there is to say, below the sign. It scrolls with it. */
  more?: ReactNode;
  /** What in the sign has to be in sight from the start, even where the panel is too short for it. */
  startAt?: RefObject<HTMLElement | null>;
};

const FADE_PX = 32; // as high as the fade above the footer

/** Scrolls as little as brings `target` out from behind the footer and its fade. */
function scrollClearOf(footer: HTMLElement, target: HTMLElement) {
  const clear = footer.getBoundingClientRect().top - FADE_PX;
  if (target.getBoundingClientRect().bottom <= clear) return;
  target.style.scrollMarginBottom = `${footer.offsetHeight + FADE_PX}px`;
  target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
}

/** Whether part of what scrolls is out of sight under the footer. */
function useMoreBelow() {
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);

  useLayoutEffect(() => {
    const content = contentRef.current!;
    const footer = footerRef.current!;
    const measure = () => {
      const hidden = content.getBoundingClientRect().bottom - footer.getBoundingClientRect().top;
      setMoreBelow(hidden > 1); // the edges may be a fraction of a pixel apart
    };
    measure();
    // Captured, as a scroll does not bubble up from the panel.
    window.addEventListener('scroll', measure, { capture: true, passive: true });
    window.addEventListener('resize', measure);
    // jsdom has none.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(content);
    observer?.observe(footer);
    return () => {
      window.removeEventListener('scroll', measure, { capture: true });
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  return { contentRef, footerRef, moreBelow };
}

/**
 * What a round or a game came to: a road sign standing at the edge of the harbour at dusk. Below
 * the waterline, in `children`, are the score and what to do next. They stay in view when the
 * panel is too short for everything, and the sign scrolls, with whatever is in `more`.
 */
export function Roadside({ heading, sign, more, startAt, children, ...rest }: RoadsideProps) {
  const { contentRef, footerRef, moreBelow } = useMoreBelow();

  // Once only, as from then on the player scrolls.
  useLayoutEffect(() => {
    if (startAt?.current) scrollClearOf(footerRef.current!, startAt.current);
  }, [startAt, footerRef]);

  return (
    <section {...rest} className="flex min-h-full flex-col">
      <div ref={contentRef} className="flex flex-1 flex-col">
        <div className="relative isolate flex flex-1 flex-col overflow-hidden px-4 pt-4 md:px-6 md:pt-5">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 -z-10 h-72 max-h-full bg-linear-to-t from-afterglow/80 via-tide-300/12 via-55% to-transparent"
          />
          {/* Rangitoto, on the far side of the water. */}
          <svg
            aria-hidden="true"
            viewBox="0 0 700 71"
            preserveAspectRatio="none"
            className="absolute inset-x-0 bottom-0 -z-10 h-12 w-full fill-harbour-700 md:h-16"
          >
            <path d="M0 71C110 66 200 47 272 25C288 20 298 13 310 13C318 13 322 16 328 13C334 9 340 0 350 0C360 0 366 9 372 13C378 16 382 13 390 13C402 13 412 20 428 25C500 47 590 66 700 71Z" />
          </svg>
          {heading}
          <div className="min-h-3 flex-1" />
          <div className="mx-auto w-full max-w-md">{sign}</div>
          <Posts className="max-h-40 min-h-4 w-3/5 max-w-[17rem] flex-1" />
        </div>
        {/* The space below leaves room for a focus ring above the footer. */}
        {more && <div className="space-y-2 bg-sunken px-4 pt-4 pb-2 md:px-6">{more}</div>}
      </div>
      <div
        ref={footerRef}
        data-testid="roadside-footer"
        className="sticky bottom-0 z-10 bg-sunken px-4 py-4 md:px-6"
      >
        <div
          aria-hidden="true"
          data-testid="roadside-fade"
          className={cx(
            'pointer-events-none absolute inset-x-0 bottom-full h-8 bg-linear-to-t from-sunken to-transparent transition-opacity duration-150',
            moreBelow ? 'opacity-100' : 'opacity-0',
          )}
        />
        {children}
      </div>
    </section>
  );
}
