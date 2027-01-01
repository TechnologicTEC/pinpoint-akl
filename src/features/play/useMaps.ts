import { useEffect, useState } from 'react';
import { useApi } from '../../api/context';
import type { MapInfo } from '../../lib/types';

type Outcome = { attempt: number; maps: MapInfo[] | null };

/** Loads the list of maps. `retry` asks again after a failure. */
export function useMaps() {
  const api = useApi();
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.listMaps().then(
      (maps) => {
        if (current) setOutcome({ attempt, maps });
      },
      () => {
        if (current) setOutcome({ attempt, maps: null });
      },
    );
    return () => {
      current = false;
    };
  }, [api, attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  const settled = outcome?.attempt === attempt ? outcome : null;
  return {
    loading: settled === null,
    failed: settled !== null && settled.maps === null,
    maps: settled?.maps ?? [],
    retry: () => setAttempt((n) => n + 1),
  };
}
