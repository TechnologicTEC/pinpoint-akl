import { useEffect, useState } from 'react';
import suburbsUrl from '../../../data/geo/suburbs.geojson?url';
import type { SuburbFeature } from './suburbShapes';

type Outcome = { attempt: number; features: SuburbFeature[] | null };

/** The site's suburb file, fetched when the page that needs it opens. It is 1.3 MB. */
export function useSuburbFile() {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    const leaving = new AbortController();
    const load = async () => {
      const response = await fetch(suburbsUrl, { signal: leaving.signal });
      if (!response.ok) throw new Error(`${response.status} for ${response.url}`);
      return ((await response.json()) as { features: SuburbFeature[] }).features;
    };
    load().then(
      (features) => {
        if (!leaving.signal.aborted) setOutcome({ attempt, features });
      },
      () => {
        if (!leaving.signal.aborted) setOutcome({ attempt, features: null });
      },
    );
    return () => leaving.abort();
  }, [attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  const settled = outcome?.attempt === attempt;
  return {
    features: settled ? outcome.features : null,
    failed: settled && outcome.features === null,
    retry: () => setAttempt(attempt + 1),
  };
}
