import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatScore } from '../../lib/format';
import type { ExplorerProgress, OnlineApi } from '../../lib/onlineTypes';
import type { Medal } from '../../lib/types';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button } from '../../ui';
import { MedalMark } from './MedalMark';
import {
  describeSuburb,
  MEDAL_FROM,
  MEDAL_NAMES,
  medalFor,
  tally,
  type SuburbRecord,
  type Tally,
} from './medals';
import { lookAt, WHOLE_MAP, type MapView } from './mapView';
import { SuburbMap, type MapSuburb } from './SuburbMap';
import { MAP_SIZE, roomiestSpots, toShapes, type SuburbFeature } from './suburbShapes';
import { SuburbTable } from './SuburbTable';
import { useSuburbFile } from './useSuburbFile';

const BEST_FIRST: readonly Medal[] = ['gold', 'silver', 'bronze'];

function Numbers({ counts }: { counts: Tally }) {
  return (
    <>
      <p className="text-2xl font-black">
        {counts.total === 0
          ? 'No suburb can be played yet.'
          : `${formatScore(counts.found)} of ${formatScore(counts.total)} suburbs found`}
      </p>
      <dl className="mt-4 flex gap-6 sm:gap-9">
        {BEST_FIRST.map((medal) => (
          <div key={medal} className="grid grid-cols-[auto_auto] items-center gap-x-2.5">
            <MedalMark medal={medal} className="col-start-1 row-span-2 row-start-1 size-9 text-lg" />
            {/* The label comes first for a screen reader and sits under the figure on screen. */}
            <dt className="col-start-2 row-start-2 text-sm leading-tight text-ink-muted">
              {MEDAL_NAMES[medal]}
            </dt>
            <dd
              data-testid={`explore-${medal}`}
              className="col-start-2 row-start-1 text-2xl leading-none font-black"
            >
              {formatScore(counts[medal])}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function MapKey() {
  return (
    <ul
      role="list"
      aria-label="Key to the map"
      className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-muted"
    >
      {BEST_FIRST.map((medal) => (
        <li key={medal} className="flex items-center gap-2">
          <MedalMark medal={medal} />
          {MEDAL_NAMES[medal]}
        </li>
      ))}
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="size-6 rounded-full bg-line" />
        No medal yet
      </li>
      <li className="flex items-center gap-2">
        {/* As on the map, where the sea is behind it. */}
        <span aria-hidden="true" className="size-6 overflow-hidden rounded-full bg-sunken">
          <span className="block size-full bg-line opacity-40" />
        </span>
        Dimmer: can’t be played yet
      </li>
    </ul>
  );
}

function HowMedalsWork() {
  return (
    <section>
      <h2>How medals work</h2>
      <p className="mt-3">
        Your best round in a suburb earns its medal: bronze from {formatScore(MEDAL_FROM.bronze)},
        silver from {formatScore(MEDAL_FROM.silver)} and gold from {formatScore(MEDAL_FROM.gold)}.
        Your first medal there means you’ve found it.
      </p>
      <p className="mt-3">
        Rounds on official maps count, whether you play solo or with others. Suburb Streak and
        community maps don’t.
      </p>
    </section>
  );
}

/** What the file and the player's progress say together. */
function recordsOf(features: SuburbFeature[], progress: ExplorerProgress): SuburbRecord[] {
  const bests = new Map(progress.suburbs.map(({ suburbId, bestScore }) => [suburbId, bestScore]));
  const available = new Set(progress.available);
  return features.map(({ properties: { id, name, aliases } }) => {
    const best = bests.get(id) ?? null;
    return {
      id,
      name,
      aliases,
      best,
      medal: best === null ? null : medalFor(best),
      playable: available.has(id),
    };
  });
}

/** The medals that are in no row of the table, as nothing there can be played any more. */
function OtherMedals({ suburbs }: { suburbs: SuburbRecord[] }) {
  const names = suburbs.flatMap(({ name, medal, playable }) =>
    medal && !playable ? [`${name} (${medal})`] : [],
  );
  if (names.length === 0) return null;
  return (
    <p className="mt-4 text-sm text-ink-muted">
      {`Your medals still count in suburbs that can’t be played right now: ${names.join(', ')}.`}
    </p>
  );
}

function Explorer({ progress }: { progress: ExplorerProgress }) {
  const { features, failed, retry } = useSuburbFile();
  const [view, setView] = useState<MapView>(WHOLE_MAP);
  const [chosen, setChosen] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);

  const drawing = useMemo(() => {
    if (!features) return null;
    return { shapes: toShapes(features, MAP_SIZE), spots: roomiestSpots(features, MAP_SIZE) };
  }, [features]);
  const suburbs = useMemo(() => features && recordsOf(features, progress), [features, progress]);
  const onMap = useMemo<MapSuburb[] | null>(
    () =>
      drawing &&
      suburbs &&
      suburbs.map(({ id, medal, playable }, index) => ({
        id,
        d: drawing.shapes[index].d,
        spot: drawing.spots.get(id)!,
        medal,
        playable,
      })),
    [drawing, suburbs],
  );

  // From the table, the suburb can be too small to make out and the map out of sight.
  const chooseFromTable = useCallback(
    (id: string) => {
      setChosen(id);
      const spot = drawing?.spots.get(id);
      if (spot) setView((now) => lookAt(now, spot));
      mapRef.current?.scrollIntoView({ block: 'nearest' });
    },
    [drawing],
  );

  const shown = pointed ?? chosen;
  const shownSuburb = suburbs?.find(({ id }) => id === shown);
  let readout = 'Choose a suburb to see your best score there.';
  if (!onMap) readout = 'Loading the map…';
  else if (shownSuburb) readout = describeSuburb(shownSuburb);

  return (
    <>
      <Numbers counts={tally(progress)} />
      {suburbs && <OtherMedals suburbs={suburbs} />}

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
        <div ref={mapRef} className="scroll-mt-4 self-start lg:sticky lg:top-4">
          {failed ? (
            <Alert>
              <p>The map didn’t load. The list of suburbs comes from the same file.</p>
              <Button variant="secondary" className="mt-3" onClick={retry}>
                Try again
              </Button>
            </Alert>
          ) : (
            <>
              {/* Over the map, where a finger on it does not hide the words. */}
              <p
                role="status"
                data-testid="explore-suburb"
                className="mb-3 flex min-h-[2lh] items-end text-lg leading-snug font-bold lg:min-h-[1lh]"
              >
                {readout}
              </p>
              {onMap ? (
                <SuburbMap
                  suburbs={onMap}
                  shown={shown}
                  view={view}
                  onViewChange={setView}
                  onPoint={setPointed}
                  onChoose={setChosen}
                />
              ) : (
                <div className="aspect-[20/19] rounded-card border border-line bg-sunken" />
              )}
              <MapKey />
            </>
          )}
        </div>

        <div>
          <HowMedalsWork />
          <section className="mt-10">
            <h2 className="mb-4">Suburbs</h2>
            {suburbs ? (
              <SuburbTable suburbs={suburbs} chosen={chosen} onChoose={chooseFromTable} />
            ) : (
              <p className="text-ink-muted">The list comes with the map.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

type Outcome = { attempt: number; progress: ExplorerProgress | null };

/** The player's progress first: the map's file is no use without it. */
function LoadExplorer({ api }: { api: OnlineApi }) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.explorerProgress().then(
      (progress) => {
        if (current) setOutcome({ attempt, progress });
      },
      () => {
        if (current) setOutcome({ attempt, progress: null });
      },
    );
    return () => {
      current = false;
    };
  }, [api, attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  if (outcome?.attempt !== attempt) {
    return (
      <p role="status" className="text-ink-muted">
        Loading your medals…
      </p>
    );
  }

  if (!outcome.progress) {
    return (
      <Alert className="max-w-xl">
        <p>Your medals can’t be reached right now.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt(attempt + 1)}>
          Try again
        </Button>
      </Alert>
    );
  }

  return <Explorer progress={outcome.progress} />;
}

export function ExplorePage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Explore</h1>
      <div className="mt-6">
        <RequireOnline>{(api) => <LoadExplorer api={api} />}</RequireOnline>
      </div>
    </div>
  );
}
