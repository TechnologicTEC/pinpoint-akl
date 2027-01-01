import { useState } from 'react';
import { useLocation } from 'react-router';
import { DEFAULT_SETTINGS, type GameSettings, type Movement } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { Alert, Button, Card, SegmentedControl, Select, type SegmentedOption } from '../../ui';
import { ChallengeButton } from '../challenge/ChallengeButton';
import { MapCard } from './MapCard';
import { useMaps } from './useMaps';
import { DEFAULT_MAP_SLUG, useStartGame } from './useStartGame';

const MOVEMENT_OPTIONS: SegmentedOption<Movement>[] = [
  { value: 'move', label: 'Moving' },
  { value: 'nomove', label: 'No moving' },
  { value: 'nmpz', label: 'Fixed view' },
];

const MOVEMENT_EXPLANATIONS: Record<Movement, string> = {
  move: 'Walk the streets, look around and zoom in.',
  nomove: 'Stay where you land. You can still look around and zoom in.',
  nmpz: 'One view only: no walking, no turning, no zooming.',
};

const TIMER_OFF = 'off';
const TIMER_OPTIONS = [
  { seconds: null, label: 'Off' },
  { seconds: 30, label: '30 s' },
  { seconds: 60, label: '60 s' },
  { seconds: 120, label: '2 min' },
  { seconds: 300, label: '5 min' },
];

/**
 * The choices above, plus the time limit the page was sent with when it is not one of them (the
 * daily's is 180 s). A select with no option for its value shows the first one instead.
 */
function timerOptionsWith(sent: number | null) {
  if (sent === null || TIMER_OPTIONS.some(({ seconds }) => seconds === sent)) return TIMER_OPTIONS;
  const label = sent % 60 === 0 ? `${sent / 60} min` : `${sent} s`;
  return [...TIMER_OPTIONS, { seconds: sent, label }].sort(
    (a, b) => (a.seconds ?? 0) - (b.seconds ?? 0),
  );
}

/** What a link to this page may say to have chosen already, in the router's state. */
type Preset = { mapSlug?: string; settings?: GameSettings } | null;

export function PlayPage() {
  const { loading, failed, maps, retry } = useMaps();
  const { start, starting, error } = useStartGame();
  const preset = useLocation().state as Preset;
  const settings = preset?.settings ?? DEFAULT_SETTINGS;
  const [chosenSlug, setChosenSlug] = useState(preset?.mapSlug ?? DEFAULT_MAP_SLUG);
  const [movement, setMovement] = useState<Movement>(settings.movement);
  const [timeLimitS, setTimeLimitS] = useState<number | null>(settings.timeLimitS);
  // Settled on arrival, like the choice itself.
  const [timerOptions] = useState(() => timerOptionsWith(settings.timeLimitS));
  // Only with a server are there leaderboards for a map to be missing from.
  const online = useOnline().status === 'online';

  const selected = maps.find((map) => map.slug === chosenSlug) ?? maps[0];
  const chosenSettings = { movement, timeLimitS, rounds: DEFAULT_SETTINGS.rounds };

  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Choose a map</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        Pick your patch of Tāmaki Makaurau, then set how you want to play. Every game is five
        rounds.
      </p>

      {/* On a wide screen the settings and the start button share a card. On a narrow one only the
          settings have it, and the button is part of this column, so that it can stick to the
          bottom of the screen all the way down. Whatever takes the focus scrolls clear of it. */}
      <div className="mt-9 flex flex-col gap-8 max-lg:[&_:is(button,select)]:scroll-mb-28 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10">
        <div>
          {loading && (
            <p role="status" className="text-ink-muted">
              Loading maps…
            </p>
          )}
          {failed && (
            <Alert>
              <p>The maps didn’t load.</p>
              <Button variant="secondary" className="mt-3" onClick={retry}>
                Try again
              </Button>
            </Alert>
          )}
          {!loading && !failed && maps.length === 0 && (
            <p className="text-ink-muted">There are no maps to play yet.</p>
          )}
          {maps.length > 0 && (
            <div
              role="group"
              aria-label="Map"
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
            >
              {maps.map((map) => (
                <MapCard
                  key={map.slug}
                  map={map}
                  selected={map === selected}
                  localOnly={online && !map.online}
                  onSelect={() => setChosenSlug(map.slug)}
                />
              ))}
            </div>
          )}
        </div>

        <Card
          as="section"
          aria-labelledby="settings-heading"
          className="max-lg:contents lg:sticky lg:top-6"
        >
          <Card className="lg:contents">
            <h2 id="settings-heading">Settings</h2>

            <h3 id="movement-label" className="mt-5 text-base">
              Movement
            </h3>
            <SegmentedControl
              name="movement"
              options={MOVEMENT_OPTIONS}
              value={movement}
              onChange={setMovement}
              aria-labelledby="movement-label"
              aria-describedby="movement-explanation"
              className="mt-2"
            />
            <p
              id="movement-explanation"
              data-testid="movement-explanation"
              aria-live="polite"
              className="mt-2 text-sm text-ink-muted"
            >
              {MOVEMENT_EXPLANATIONS[movement]}
            </p>

            <label htmlFor="round-timer" className="mt-6 block font-extrabold">
              Round timer
            </label>
            <Select
              id="round-timer"
              data-testid="timer-select"
              className="mt-2"
              value={timeLimitS ?? TIMER_OFF}
              onChange={(event) =>
                setTimeLimitS(event.target.value === TIMER_OFF ? null : Number(event.target.value))
              }
            >
              {timerOptions.map(({ seconds, label }) => (
                <option key={label} value={seconds ?? TIMER_OFF}>
                  {label}
                </option>
              ))}
            </Select>
          </Card>

          <div className="max-lg:sticky max-lg:bottom-0 max-lg:border-t max-lg:border-line max-lg:bg-page max-lg:py-3 lg:mt-7">
            <Button
              size="lg"
              data-testid="start-game"
              className="w-full"
              disabled={!selected}
              busy={starting}
              onClick={() => {
                if (selected) start(selected.slug, chosenSettings);
              }}
            >
              {starting ? 'Starting…' : 'Start game'}
            </Button>
            {error && <Alert className="mt-4">{error}</Alert>}
          </div>
          {/* Below the start button, and outside the part of it that sticks. */}
          {selected && (
            <ChallengeButton map={selected} settings={chosenSettings} className="lg:mt-3" />
          )}
        </Card>
      </div>
    </div>
  );
}

export default PlayPage;
