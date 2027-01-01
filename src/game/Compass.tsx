import { compassPoint } from './bearing';

type CompassProps = {
  heading: number;
  /** Left out when the view is fixed: the compass then only shows the heading. */
  onFaceNorth?: () => void;
};

const LAYOUT =
  'flex min-h-11 min-w-11 items-center justify-center gap-2 px-2 font-extrabold sm:px-3';

/** The way the player is facing, as a needle that points north and the nearest compass point. */
export function Compass({ heading, onFaceNorth }: CompassProps) {
  const { name, short } = compassPoint(heading);
  const face = (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 28"
        className="h-7 w-5 shrink-0"
        style={{ rotate: `${-heading}deg` }}
      >
        <path d="M10 1l6 13H4z" className="fill-sand-50" />
        <path d="M10 27L4 14h12z" className="fill-tide-300/45" />
      </svg>
      {/* Two letters wide, so the sign keeps its size as the view turns. The smallest phones have
          room for the needle only. */}
      <span aria-hidden="true" className="w-[1.4em] text-left max-[24rem]:hidden">
        {short}
      </span>
    </>
  );

  if (!onFaceNorth) {
    return (
      <div data-testid="compass" role="img" aria-label={`Facing ${name}`} className={LAYOUT}>
        {face}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid="compass"
      aria-label={`Facing ${name}. Turn to face north`}
      aria-keyshortcuts="N"
      title="Face north (N)"
      onClick={onFaceNorth}
      className={`${LAYOUT} rounded-sm transition-colors duration-150 hover:bg-sand-50/15 active:bg-sand-50/25`}
    >
      {face}
    </button>
  );
}
