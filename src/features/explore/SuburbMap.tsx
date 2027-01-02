import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Medal } from '../../lib/types';
import { Button, cx } from '../../ui';
import { MEDAL_FILLS, MEDAL_NAMES } from './medals';
import { MAX_ZOOM, moveBy, viewBoxOf, WHOLE_MAP, zoomTo, type MapView } from './mapView';
import { MAP_SIZE, type Spot } from './suburbShapes';

export type MapSuburb = {
  id: string;
  d: string;
  spot: Spot;
  medal: Medal | null;
  playable: boolean;
};

const LETTER_PX = 13;
/** From a letter's middle to the nearest edge of its suburb. */
const LETTER_ROOM_PX = 8;
const DRAG_PX = 6; // less than this is an unsteady tap
const KEY_STEP = 0.25; // how far an arrow key moves, as a share of what is in view

const ARROWS = new Map([
  ['ArrowLeft', { x: -1, y: 0 }],
  ['ArrowRight', { x: 1, y: 0 }],
  ['ArrowUp', { x: 0, y: -1 }],
  ['ArrowDown', { x: 0, y: 1 }],
]);

const placeOf = ({ clientX, clientY }: { clientX: number; clientY: number }) =>
  `${clientX} ${clientY}`;

const suburbAt = (event: { target: EventTarget }): string | null =>
  (event.target as Element).getAttribute('data-suburb');

/** The fills. On their own because they stay as they are while the map moves. */
const Shapes = memo(function Shapes({ suburbs }: { suburbs: MapSuburb[] }) {
  return (
    <g fillRule="evenodd" strokeWidth="0.75" strokeLinejoin="round" className="stroke-sunken">
      {suburbs.map(({ id, d, medal, playable }) => (
        <path
          key={id}
          d={d}
          data-suburb={id}
          data-medal={medal ?? 'none'}
          vectorEffect="non-scaling-stroke"
          className={cx(!medal && 'fill-line', !playable && 'opacity-40')}
          style={medal ? { fill: MEDAL_FILLS[medal] } : undefined}
        />
      ))}
    </g>
  );
});

function MapButton({
  label,
  off,
  onPress,
  children,
}: {
  label: string;
  off: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    // Not `disabled` at the limit, which would take the focus from whoever is pressing it.
    <Button
      variant="secondary"
      aria-label={label}
      aria-disabled={off}
      onClick={off ? undefined : onPress}
      className="w-11 px-0! shadow-raised aria-disabled:text-line-strong"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-5 shrink-0"
      >
        {children}
      </svg>
    </Button>
  );
}

/**
 * The suburbs, drawn from the site's own file and coloured by medal. It is a picture of the table,
 * which has everything in words, so none of its shapes is a control.
 */
export function SuburbMap({
  suburbs,
  shown,
  view,
  onViewChange,
  onPoint,
  onChoose,
}: {
  suburbs: MapSuburb[];
  /** The suburb to outline. */
  shown: string | null;
  view: MapView;
  onViewChange: (view: MapView) => void;
  /** A mouse is over this suburb, or over none. */
  onPoint: (id: string | null) => void;
  onChoose: (id: string) => void;
}) {
  const keysId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [widthPx, setWidthPx] = useState(MAP_SIZE.width);
  const drag = useRef<{ x: number; y: number; from: MapView; moved: boolean } | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidthPx(entry.contentRect.width);
    });
    observer.observe(svgRef.current!);
    return () => observer.disconnect();
  }, []);

  // Where the mouse last was, on the map or off it. The map's own handlers hear of a move first.
  const mouseAt = useRef('');
  useEffect(() => {
    const note = (event: globalThis.PointerEvent) => {
      mouseAt.current = placeOf(event);
    };
    document.addEventListener('pointermove', note);
    return () => document.removeEventListener('pointermove', note);
  }, []);

  const zoomed = view.zoom > 1;
  const unitsPerPx = MAP_SIZE.width / view.zoom / widthPx;
  const outlined = suburbs.find(({ id }) => id === shown);

  function handlePointerDown(event: PointerEvent) {
    drag.current =
      zoomed && event.isPrimary && event.button === 0
        ? { x: event.clientX, y: event.clientY, from: view, moved: false }
        : null;
  }

  function handlePointerMove(event: PointerEvent) {
    // A finger only taps, and a mouse that is where it was has had the page scroll beneath it.
    const still = mouseAt.current === placeOf(event);
    if (event.pointerType !== 'touch' && !still) onPoint(suburbAt(event));

    const held = drag.current;
    if (!held || event.buttons === 0) return;
    const right = event.clientX - held.x;
    const down = event.clientY - held.y;
    if (!held.moved) {
      if (Math.hypot(right, down) < DRAG_PX) return;
      held.moved = true;
      svgRef.current!.setPointerCapture(event.pointerId);
    }
    onViewChange(moveBy(held.from, -right * unitsPerPx, -down * unitsPerPx));
  }

  function handleClick(event: MouseEvent) {
    if (drag.current?.moved) return; // the end of a drag
    const id = suburbAt(event);
    if (id) onChoose(id);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = ARROWS.get(event.key);
    if (arrow && zoomed) {
      const step = KEY_STEP / view.zoom;
      onViewChange(
        moveBy(view, arrow.x * step * MAP_SIZE.width, arrow.y * step * MAP_SIZE.height),
      );
    } else if (event.key === '+' || event.key === '=') {
      onViewChange(zoomTo(view, view.zoom * 2));
    } else if (event.key === '-') {
      onViewChange(zoomTo(view, view.zoom / 2));
    } else {
      return;
    }
    event.preventDefault(); // the page would scroll too
  }

  return (
    <div className="relative overflow-hidden rounded-card border border-line bg-sunken">
      <p id={keysId} className="sr-only">
        Press + and − to zoom. Once it is zoomed in, the arrow keys move it.
      </p>
      <svg
        ref={svgRef}
        role="img"
        aria-label="Map of Auckland’s suburbs, coloured by your medals: a picture of the table"
        aria-describedby={keysId}
        tabIndex={0}
        viewBox={viewBoxOf(view)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => onPoint(null)}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={cx(
          'block aspect-[20/19] w-full rounded-card select-none focus-visible:-outline-offset-4',
          // A finger drags the map only once there is more of it out of view.
          zoomed ? 'cursor-grab touch-pinch-zoom active:cursor-grabbing' : 'touch-manipulation',
        )}
      >
        <Shapes suburbs={suburbs} />
        {outlined && (
          <path
            data-testid="suburb-outline"
            d={outlined.d}
            fill="none"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className="pointer-events-none stroke-ink"
          />
        )}
        <g
          textAnchor="middle"
          fontSize={LETTER_PX * unitsPerPx}
          className="pointer-events-none font-black"
        >
          {suburbs.map(
            ({ id, medal, playable, spot }) =>
              medal &&
              spot.room >= LETTER_ROOM_PX * unitsPerPx && (
                <text
                  key={id}
                  x={spot.x}
                  y={spot.y}
                  dy="0.35em"
                  className={playable ? 'fill-on-selected' : 'fill-ink'}
                >
                  {MEDAL_NAMES[medal][0]}
                </text>
              ),
          )}
        </g>
      </svg>
      <div className="absolute top-2 right-2 flex flex-col gap-2">
        <MapButton
          label="Zoom in"
          off={view.zoom >= MAX_ZOOM}
          onPress={() => onViewChange(zoomTo(view, view.zoom * 2))}
        >
          <path d="M10 4v12M4 10h12" />
        </MapButton>
        <MapButton
          label="Zoom out"
          off={!zoomed}
          onPress={() => onViewChange(zoomTo(view, view.zoom / 2))}
        >
          <path d="M4 10h12" />
        </MapButton>
        <MapButton label="Show the whole map" off={!zoomed} onPress={() => onViewChange(WHOLE_MAP)}>
          <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />
        </MapButton>
      </div>
    </div>
  );
}
