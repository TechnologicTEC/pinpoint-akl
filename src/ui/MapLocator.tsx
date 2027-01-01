import type { Bounds } from '../lib/types';
import { COAST_FRAME, COAST_ISLANDS, COAST_LAND, type CoastPoint } from './aucklandCoast';
import { cx } from './cx';

// Drawing units. The frame is about 67 km east to west and 63 km north to south.
const WIDTH = 100;
const HEIGHT = 95;
const PER_LNG = WIDTH / (COAST_FRAME.east - COAST_FRAME.west);
const PER_LAT = HEIGHT / (COAST_FRAME.north - COAST_FRAME.south);
const STROKE = 3;
/** Smallest side drawn for a region, so a few city blocks still show up. */
const MIN_SIDE = 9;

const x = (lng: number) => (lng - COAST_FRAME.west) * PER_LNG;
const y = (lat: number) => (COAST_FRAME.north - lat) * PER_LAT;

const ring = (points: readonly CoastPoint[]) =>
  `M${points.map(([lng, lat]) => `${x(lng).toFixed(1)} ${y(lat).toFixed(1)}`).join('L')}Z`;

const LAND_PATH = COAST_LAND.map(ring).join('');

/** One side of the region box: no shorter than MIN_SIDE and kept inside the frame. */
function side(start: number, end: number, limit: number): [from: number, length: number] {
  const length = Math.min(Math.max(end - start, MIN_SIDE), limit - STROKE);
  const centred = (start + end) / 2 - length / 2;
  const from = Math.min(Math.max(centred, STROKE / 2), limit - STROKE / 2 - length);
  return [from, length];
}

/**
 * A thumbnail of Tāmaki Makaurau with one region boxed, to show where a map
 * sits and how much ground it covers. Decorative: the map's name says the same.
 */
export function MapLocator({ bounds, className }: { bounds: Bounds; className?: string }) {
  const [left, width] = side(x(bounds.west), x(bounds.east), WIDTH);
  const [top, height] = side(y(bounds.north), y(bounds.south), HEIGHT);

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className={cx('aspect-[100/95] shrink-0 rounded-md bg-sunken', className)}
    >
      <g className="fill-line stroke-line" strokeWidth="1.5" strokeLinejoin="round">
        <path d={LAND_PATH} />
        {COAST_ISLANDS.map(({ centre: [lng, lat], radii: [lngRadius, latRadius] }) => (
          <ellipse
            key={`${lng},${lat}`}
            cx={x(lng)}
            cy={y(lat)}
            rx={lngRadius * PER_LNG}
            ry={latRadius * PER_LAT}
          />
        ))}
      </g>
      <rect
        x={left}
        y={top}
        width={width}
        height={height}
        rx="3"
        strokeWidth={STROKE}
        className="fill-selected/25 stroke-selected"
      />
    </svg>
  );
}
