import { cx, PinMark } from '../ui';
import { FINDING_STREET } from './text';

/**
 * Hides the panorama until it shows the right street, then fades away. It comes back at once,
 * so the last round's street never shows through. The screen's status element says the same words
 * to a screen reader, so the ones here are for the eye alone.
 */
export function LoadingCover({ shown }: { shown: boolean }) {
  return (
    <div
      className={cx(
        'absolute inset-0 grid place-items-center bg-page',
        !shown && 'invisible opacity-0 transition-[opacity,visibility] duration-300',
      )}
    >
      {shown && (
        // Held back a moment, so that a quick load does not flash a message.
        <div className="flex flex-col items-center gap-3 transition-opacity delay-200 duration-200 starting:opacity-0">
          <PinMark className="h-16" />
          <p aria-hidden="true" className="text-lg font-bold">
            {FINDING_STREET}
          </p>
        </div>
      )}
    </div>
  );
}
