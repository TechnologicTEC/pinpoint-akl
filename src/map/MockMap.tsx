import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import type { Bounds, GuessMapProps, LatLng, ResultMapProps } from '../lib/types';
import { fractionToLatLng, latLngToFraction } from './project';

const GUESS_COLOUR = '#d6453d';
const ANSWER_COLOUR = '#0b1f3a';
const OUTLINE = '#ffffff';
const AREA_FILL_OPACITY = 0.3;
const KEY_STEP = 0.05; // how far one arrow key moves the pin, as a share of the map

// A teal rectangle under a faint grid, eight cells each way.
const GRID_LINE = 'rgba(255, 255, 255, 0.09) 1px, transparent 1px';
const SURFACE: CSSProperties = {
  backgroundColor: '#14506b',
  backgroundImage: `linear-gradient(${GRID_LINE}), linear-gradient(90deg, ${GRID_LINE})`,
  backgroundSize: '12.5% 12.5%',
};

// A teardrop whose tip is at the origin and whose head is centred on (0, -22).
const PIN_PATH = 'M 0 0 C -3 -8 -10 -13 -10 -22 A 10 10 0 1 1 10 -22 C 10 -13 3 -8 0 0 Z';

const ARROWS = new Map([
  ['ArrowLeft', { x: -KEY_STEP, y: 0 }],
  ['ArrowRight', { x: KEY_STEP, y: 0 }],
  ['ArrowUp', { x: 0, y: -KEY_STEP }],
  ['ArrowDown', { x: 0, y: KEY_STEP }],
]);

type Fraction = { x: number; y: number };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

// Where a position sits on the map; one outside the bounds is held at the edge.
function placeOf(bounds: Bounds, position: LatLng): Fraction {
  const { x, y } = latLngToFraction(bounds, position);
  return { x: clamp(x), y: clamp(y) };
}

function at({ x, y }: Fraction): CSSProperties {
  return { left: `${x * 100}%`, top: `${y * 100}%` };
}

const MARKER_TEXT = { textAnchor: 'middle', dominantBaseline: 'central', fill: OUTLINE } as const;

function Pin(props: { testId: string; place: Fraction; colour: string; label?: string }) {
  return (
    <svg
      data-testid={props.testId}
      aria-hidden="true"
      viewBox="-12 -34 24 34"
      className="pointer-events-none absolute h-[34px] w-6 -translate-x-1/2 -translate-y-full overflow-visible"
      style={at(props.place)}
    >
      <path d={PIN_PATH} fill={props.colour} stroke={OUTLINE} strokeWidth="2" />
      {props.label ? (
        <text y="-22" fontSize="11" fontWeight="700" {...MARKER_TEXT}>
          {props.label}
        </text>
      ) : (
        <circle cy="-22" r="3.5" fill={OUTLINE} />
      )}
    </svg>
  );
}

function AnswerDisc(props: { place: Fraction; label?: string }) {
  return (
    <svg
      data-testid="result-answer"
      aria-hidden="true"
      viewBox="-11 -11 22 22"
      className="pointer-events-none absolute size-[22px] -translate-x-1/2 -translate-y-1/2 overflow-visible"
      style={at(props.place)}
    >
      <circle r="8" fill={ANSWER_COLOUR} stroke={OUTLINE} strokeWidth="3" />
      {props.label && (
        <text fontSize="10" fontWeight="700" {...MARKER_TEXT}>
          {props.label}
        </text>
      )}
    </svg>
  );
}

function SampleTag() {
  return (
    <p className="pointer-events-none absolute bottom-2 left-2 rounded bg-sunken/80 px-1.5 py-0.5 font-mono text-[10px] text-ink">
      Sample map
    </p>
  );
}

// Stands in for the guess map when no Google key is configured.
export function MockGuessMap({ bounds, guess, onGuessChange, disabled = false }: GuessMapProps) {
  const pin = guess && placeOf(bounds, guess);

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    if (disabled) return;
    const box = event.currentTarget.getBoundingClientRect();
    // A box with no size, as in a test without layout, counts as clicked in the middle.
    const x = box.width > 0 ? (event.clientX - box.left) / box.width : 0.5;
    const y = box.height > 0 ? (event.clientY - box.top) / box.height : 0.5;
    onGuessChange(fractionToLatLng(bounds, x, y));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = ARROWS.get(event.key);
    if (disabled || !step) return;
    event.preventDefault(); // the arrow keys would otherwise scroll the page
    const from = pin ?? { x: 0.5, y: 0.5 };
    onGuessChange(fractionToLatLng(bounds, clamp(from.x + step.x), clamp(from.y + step.y)));
  }

  return (
    <div
      data-testid="mock-map"
      role="application"
      aria-label="Sample map. Click, or press the arrow keys, to place your pin."
      aria-disabled={disabled}
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={`absolute inset-0 overflow-hidden select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
        disabled ? 'cursor-default' : 'cursor-crosshair'
      }`}
      style={SURFACE}
    >
      <SampleTag />
      {pin && <Pin testId="guess-pin" place={pin} colour={GUESS_COLOUR} />}
    </div>
  );
}

type Area = NonNullable<ResultMapProps['areas']>[number];

// An area's outline, filled. A ring inside another is a hole.
function AreaShape({ bounds, area }: { bounds: Bounds; area: Area }) {
  const { paths, color = ANSWER_COLOUR } = area;
  const ring = (path: LatLng[]) => {
    const points = path.map((position) => {
      const { x, y } = placeOf(bounds, position);
      return `${x * 100} ${y * 100}`;
    });
    return `M${points.join('L')}Z`;
  };
  return (
    <path
      data-testid="map-area"
      d={paths.map(ring).join('')}
      fill={color}
      fillOpacity={AREA_FILL_OPACITY}
      fillRule="evenodd"
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  );
}

// Stands in for the result map: the areas, and over them each round's answer, its guess and a line
// between them.
export function MockResultMap({ bounds, rounds, areas = [] }: ResultMapProps) {
  return (
    <div
      data-testid="mock-result-map"
      role="img"
      aria-label="Sample map of the results"
      className="absolute inset-0 overflow-hidden select-none"
      style={SURFACE}
    >
      <SampleTag />
      {areas.length > 0 && (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          {areas.map((area, index) => (
            <AreaShape key={index} bounds={bounds} area={area} />
          ))}
        </svg>
      )}
      {rounds.map(({ actual, guess, label, color = GUESS_COLOUR }, index) => {
        const answer = placeOf(bounds, actual);
        const pin = guess && placeOf(bounds, guess);
        return (
          <div key={index} data-testid="result-round" className="absolute inset-0">
            {pin && (
              <svg
                aria-hidden="true"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
              >
                <line
                  data-testid="result-line"
                  x1={pin.x * 100}
                  y1={pin.y * 100}
                  x2={answer.x * 100}
                  y2={answer.y * 100}
                  stroke={color}
                  strokeWidth="3"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            <AnswerDisc place={answer} label={pin ? undefined : label} />
            {pin && <Pin testId="result-guess" place={pin} colour={color} label={label} />}
          </div>
        );
      })}
    </div>
  );
}
