import { useId, useState } from 'react';
import { formatTimeLimit, MOVEMENT_LABELS } from '../../lib/format';
import { MODE_LIMITS, type LobbyInfo, type PartyMode } from '../../lib/partyTypes';
import type { GameSettings, MapInfo, Movement } from '../../lib/types';
import { Alert, Button, SegmentedControl, Select, type SegmentedOption } from '../../ui';
import { useMaps, useMyMaps } from '../play/useMaps';
import { MODE_NAMES, MODE_RULES } from './modeText';

const MODES = Object.keys(MODE_NAMES) as PartyMode[];
const MOVEMENT_OPTIONS: SegmentedOption<Movement>[] = (
  Object.keys(MOVEMENT_LABELS) as Movement[]
).map((value) => ({ value, label: MOVEMENT_LABELS[value] }));
// A party's rounds always have a clock, of 10 s to 10 min.
const TIME_LIMITS_S = [10, 20, 30, 45, 60, 90, 120, 180, 240, 300, 600];
const ROUND_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// A match seldom gets through more places than this. A map with fewer comes with a note.
const PLENTY_OF_PLACES = 30;

/** What a map's size means for a match on it, or null when it has places enough. */
function sizeNote({ locationCount }: MapInfo): string | null {
  if (locationCount >= PLENTY_OF_PLACES) return null;
  return `This map has ${locationCount} places, so a match on it ends after ${locationCount} rounds at most.`;
}

type LobbySettingsProps = {
  lobby: LobbyInfo;
  isHost: boolean;
  /** Something is on its way to the server. */
  busy: boolean;
  onChange: (mode: PartyMode, mapSlug: string, settings: GameSettings) => void;
};

/** What is to be played: the host's to change, and everyone else's to read. */
export function LobbySettings({ lobby, isHost, busy, onChange }: LobbySettingsProps) {
  return isHost ? (
    <Controls lobby={lobby} busy={busy} onChange={onChange} />
  ) : (
    <Terms lobby={lobby} />
  );
}

function Terms({ lobby: { mode, map, settings } }: { lobby: LobbyInfo }) {
  const terms = [
    ['Mode', MODE_NAMES[mode]],
    ['Map', map.name],
    ['Movement', MOVEMENT_LABELS[settings.movement]],
    ['Round time', formatTimeLimit(settings.timeLimitS)],
    ...(mode === 'classic' ? [['Rounds', settings.rounds]] : []),
  ];
  const note = sizeNote(map);
  return (
    <>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1">
        {terms.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-ink-muted">{term}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-ink-muted">{MODE_RULES[mode]}</p>
      {note && <p className="mt-3 text-sm text-ink-muted">{note}</p>}
    </>
  );
}

type Choice = { mode: PartyMode; mapSlug: string; settings: GameSettings };

function Controls({ lobby, busy, onChange }: Omit<LobbySettingsProps, 'isHost'>) {
  const { loading, failed, maps, retry } = useMaps();
  const { maps: myMaps, failed: myMapsFailed } = useMyMaps();
  const modeId = useId();
  const rulesId = useId();
  const mapId = useId();
  const mapNoteId = useId();
  const movementId = useId();
  const timeId = useId();
  const roundsId = useId();

  // What was chosen is shown while it is on its way, which it may have to wait for: the lobby does one
  // thing at a time. After that the server's word is.
  const [sent, setSent] = useState<Choice | null>(null);
  if (sent && !busy) setSent(null);
  const shown = sent ?? { mode: lobby.mode, mapSlug: lobby.map.slug, settings: lobby.settings };
  const { mode, mapSlug, settings } = shown;

  function choose(change: Partial<Choice>) {
    const next = { ...shown, ...change };
    setSent(next);
    onChange(next.mode, next.mapSlug, next.settings);
  }

  const onlineMaps = maps.filter((map) => map.online);
  // The lobby's own map is there to be named, whatever has loaded.
  const listed = [...onlineMaps, ...myMaps].some((map) => map.slug === lobby.map.slug);
  const mapOptions = listed ? onlineMaps : [lobby.map, ...onlineMaps];
  const shownMap = [lobby.map, ...onlineMaps, ...myMaps].find((map) => map.slug === mapSlug);
  const { timeLimitS } = settings;
  const timeLimits =
    timeLimitS === null || TIME_LIMITS_S.includes(timeLimitS)
      ? TIME_LIMITS_S
      : [...TIME_LIMITS_S, timeLimitS].sort((a, b) => a - b);

  return (
    <>
      <label htmlFor={modeId} className="mt-4 block font-extrabold">
        Mode
      </label>
      <Select
        id={modeId}
        className="mt-2"
        aria-describedby={rulesId}
        value={mode}
        onChange={(event) => {
          const next = event.target.value as PartyMode;
          choose({
            mode: next,
            settings: { ...settings, timeLimitS: MODE_LIMITS[next].defaultLimitS },
          });
        }}
      >
        {MODES.map((value) => (
          <option key={value} value={value}>
            {MODE_NAMES[value]}
          </option>
        ))}
      </Select>
      <p id={rulesId} aria-live="polite" className="mt-2 text-sm text-ink-muted">
        {MODE_RULES[mode]}
      </p>

      <label htmlFor={mapId} className="mt-5 block font-extrabold">
        Map
      </label>
      <Select
        id={mapId}
        className="mt-2"
        aria-describedby={mapNoteId}
        value={mapSlug}
        onChange={(event) => choose({ mapSlug: event.target.value })}
      >
        {mapOptions.map((map) => (
          <option key={map.slug} value={map.slug}>
            {map.name}
          </option>
        ))}
        {myMaps.length > 0 && (
          <optgroup label="Your maps">
            {myMaps.map((map) => (
              <option key={map.slug} value={map.slug}>
                {map.name}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
      <div id={mapNoteId} aria-live="polite" className="text-sm text-ink-muted">
        {shownMap && sizeNote(shownMap) && <p className="mt-2">{sizeNote(shownMap)}</p>}
        {myMapsFailed && <p className="mt-2">Your own maps didn’t load.</p>}
      </div>
      {loading && (
        <p role="status" className="mt-2 text-sm text-ink-muted">
          Loading maps…
        </p>
      )}
      {failed && (
        <Alert className="mt-3">
          <p>The maps didn’t load.</p>
          <Button variant="secondary" className="mt-3" onClick={retry}>
            Try again
          </Button>
        </Alert>
      )}

      <h3 id={movementId} className="mt-5 text-base">
        Movement
      </h3>
      <SegmentedControl
        name="lobby-movement"
        options={MOVEMENT_OPTIONS}
        value={settings.movement}
        onChange={(movement) => choose({ settings: { ...settings, movement } })}
        aria-labelledby={movementId}
        className="mt-2"
      />

      <label htmlFor={timeId} className="mt-5 block font-extrabold">
        Round time
      </label>
      <Select
        id={timeId}
        className="mt-2"
        value={timeLimitS ?? ''}
        onChange={(event) =>
          choose({ settings: { ...settings, timeLimitS: Number(event.target.value) } })
        }
      >
        {timeLimits.map((seconds) => (
          <option key={seconds} value={seconds}>
            {formatTimeLimit(seconds)}
          </option>
        ))}
      </Select>

      {mode === 'classic' && (
        <>
          <label htmlFor={roundsId} className="mt-5 block font-extrabold">
            Rounds
          </label>
          <Select
            id={roundsId}
            className="mt-2"
            value={settings.rounds}
            onChange={(event) =>
              choose({ settings: { ...settings, rounds: Number(event.target.value) } })
            }
          >
            {ROUND_COUNTS.map((rounds) => (
              <option key={rounds} value={rounds}>
                {rounds}
              </option>
            ))}
          </Select>
        </>
      )}
    </>
  );
}
