import { useEffect, useRef, useState } from 'react';
import suburbsUrl from '../../../data/geo/suburbs.geojson?url';
import { OFFICIAL_MAPS } from '../../data/maps';
import { boundsContains } from '../../lib/geo';
import type { OnlineApi, PoolStatus } from '../../lib/onlineTypes';
import { GameError, PanoError, type LatLng } from '../../lib/types';
import { createVerifier } from '../../pano';
import { batchesOf, pendingCandidates } from './poolQueue';

export const SUBURB_COUNT = 284;

const SUBURBS_PER_REQUEST = 40;
const LOOKUPS_AT_ONCE = 4;
const RESULTS_PER_SAVE = 50;

type Points = [number, number][];
type Verifier = Awaited<ReturnType<typeof createVerifier>>;
type Checked<T> = { item: T; panoId: string | null };

type Activity = 'idle' | 'loading-suburbs' | 'running' | 'pausing';

async function fetchJson<T>(url: string | URL): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${response.url}`);
  return (await response.json()) as T;
}

async function fetchCandidates(): Promise<Points> {
  // The site is served from a folder, so the address is relative to the page.
  const url = new URL('data/candidates.json', document.baseURI);
  return (await fetchJson<{ points: Points }>(url)).points;
}

function problemText(error: unknown): string {
  if (error instanceof PanoError) return 'Street View isn’t answering. Try again later.';
  if (error instanceof GameError) {
    return error.code === 'server_unavailable'
      ? 'The game server isn’t answering. Everything saved so far is kept, so try again in a while.'
      : `The game server refused that (${error.code}). Everything saved so far is kept.`;
  }
  return 'That didn’t work. Everything saved so far is kept, so try again.';
}

/**
 * Looks the items up, a few at a time, and returns the answers in the order of the items. Once
 * `stopping` or after a failure no more are started, and the ones under way finish first.
 */
async function lookUp<T extends LatLng>(
  items: T[],
  verify: Verifier,
  stopping: () => boolean,
): Promise<Checked<T>[]> {
  const answers: Checked<T>[] = [];
  let next = 0;
  let failed = false;

  async function worker() {
    while (next < items.length && !failed && !stopping()) {
      const index = next++;
      const item = items[index];
      try {
        answers[index] = { item, panoId: await verify({ lat: item.lat, lng: item.lng }) };
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }

  const workers = await Promise.allSettled(Array.from({ length: LOOKUPS_AT_ONCE }, worker));
  const failure = workers.find((outcome) => outcome.status === 'rejected');
  if (failure) throw failure.reason;
  return answers;
}

/** The counts once more locations are verified: each is on every map whose bounds contain it. */
function addVerified(counts: PoolStatus['verifiedByMap'], results: Checked<LatLng>[]) {
  const verified = results.filter(({ panoId }) => panoId !== null);
  return {
    ...counts,
    ...Object.fromEntries(
      OFFICIAL_MAPS.map(({ slug, bounds }) => [
        slug,
        (counts[slug] ?? 0) + verified.filter(({ item }) => boundsContains(bounds, item)).length,
      ]),
    ),
  };
}

type Run = {
  api: OnlineApi;
  points: Points;
  makeVerifier: typeof createVerifier;
  stopping: () => boolean;
  update: (change: (status: PoolStatus) => PoolStatus) => void;
};

/** Checks everything that is waiting, stale locations first, and saves as it goes. */
async function checkPool({ api, points, makeVerifier, stopping, update }: Run): Promise<void> {
  // What is waiting comes from the server each time, so a run carries on from the last save.
  const status = await api.adminStatus();
  update(() => status);
  if (stopping()) return;
  const verify = await makeVerifier();

  async function checkAll<T extends LatLng>(
    items: T[],
    save: (results: Checked<T>[]) => Promise<unknown>,
    afterSave: (status: PoolStatus, results: Checked<T>[]) => Partial<PoolStatus>,
  ) {
    for (const batch of batchesOf(items, RESULTS_PER_SAVE)) {
      const results = await lookUp(batch, verify, stopping);
      if (results.length === 0) return; // stopped before the first lookup
      await save(results);
      update((before) => ({
        ...before,
        verifiedByMap: addVerified(before.verifiedByMap, results),
        ...afterSave(before, results),
      }));
    }
  }

  await checkAll(
    status.stale,
    (results) => api.adminRecheck(results.map(({ item, panoId }) => ({ id: item.id, panoId }))),
    ({ stale }, results) => {
      const done = new Set(results.map(({ item }) => item.id));
      return { stale: stale.filter(({ id }) => !done.has(id)) };
    },
  );
  await checkAll(
    pendingCandidates(points, status.checked),
    (results) => api.adminSaveChecked(results.map(({ item, panoId }) => ({ ...item, panoId }))),
    ({ checked }, results) => ({ checked: [...checked, ...results.map(({ item }) => item.extId)] }),
  );
}

/** What the location pool holds, and the work of filling it from this browser. */
export function usePoolRun(api: OnlineApi, makeVerifier = createVerifier) {
  const [pool, setPool] = useState<{ status: PoolStatus; points: Points } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [activity, setActivity] = useState<Activity>('idle');
  const [outcome, setOutcome] = useState<'paused' | 'finished' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useRef<{ stopping: boolean } | null>(null);

  useEffect(() => {
    let current = true;
    Promise.all([api.adminStatus(), fetchCandidates()]).then(
      ([status, points]) => {
        if (current) setPool({ status, points });
      },
      () => {
        if (current) setLoadFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [api, attempt]);

  // Leaving the page is a pause: what has been looked up is still saved.
  useEffect(
    () => () => {
      if (run.current) run.current.stopping = true;
    },
    [],
  );

  const update: Run['update'] = (change) =>
    setPool((before) => before && { ...before, status: change(before.status) });

  function reload() {
    setLoadFailed(false);
    setAttempt((count) => count + 1);
  }

  async function loadSuburbs() {
    setActivity('loading-suburbs');
    setProblem(null);
    try {
      const { features } = await fetchJson<{ features: unknown[] }>(suburbsUrl);
      let sent = 0;
      for (const batch of batchesOf(features, SUBURBS_PER_REQUEST)) {
        await api.adminLoadSuburbs(batch);
        sent += batch.length;
        // Some of these may have been there already, so the server has at least this many.
        const atLeast = sent;
        update((status) => ({ ...status, suburbs: Math.max(status.suburbs, atLeast) }));
      }
    } catch (error) {
      setProblem(problemText(error));
    }
    setActivity('idle');
  }

  async function start() {
    if (!pool || run.current) return;
    const thisRun = { stopping: false };
    run.current = thisRun;
    setActivity('running');
    setOutcome(null);
    setProblem(null);
    try {
      const { points } = pool;
      await checkPool({ api, points, makeVerifier, stopping: () => thisRun.stopping, update });
      setOutcome(thisRun.stopping ? 'paused' : 'finished');
    } catch (error) {
      setProblem(problemText(error));
    }
    run.current = null;
    setActivity('idle');
  }

  function pause() {
    if (!run.current) return;
    run.current.stopping = true;
    setActivity('pausing');
  }

  return { pool, loadFailed, reload, activity, outcome, problem, loadSuburbs, start, pause };
}
