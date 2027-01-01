import { cx, PinMark } from '../ui';

/**
 * Hides the panorama until it shows the right street, then fades away. It comes back at once,
 * so the last round's street never shows through.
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
          <p className="text-lg font-bold">Finding your street…</p>
        </div>
      )}
    </div>
  );
}
