import type { HTMLAttributes, ReactNode } from 'react';
import { Posts } from './Sign';

type RoadsideProps = Omit<HTMLAttributes<HTMLElement>, 'className'> & {
  heading?: ReactNode;
  sign: ReactNode;
};

/**
 * What a round or a game came to: a road sign standing at the edge of the harbour at dusk. Below
 * the waterline, in `children`, are the score and what to do next. They stay in view when the
 * panel is too short for everything, and the sign scrolls.
 */
export function Roadside({ heading, sign, children, ...rest }: RoadsideProps) {
  return (
    <section {...rest} className="flex min-h-full flex-col">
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
      <div className="sticky bottom-0 z-10 bg-sunken px-4 py-4 md:px-6">{children}</div>
    </section>
  );
}
