import { useEffect, useState } from 'react';
import { useApi } from '../../api/context';
import type { MapInfo } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';

type Outcome = { attempt: number; maps: MapInfo[] | null };

/**
 * Loads the list of maps, and again once a lost server is back, as the list made without it has no
 * map online. Until the new one arrives the old one stays. `retry` asks again after a failure.
 */
export function useMaps() {
  const api = useApi();
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const { status } = useOnline();
  const [lastStatus, setLastStatus] = useState(status);
  const [reconnects, setReconnects] = useState(0);
  if (status !== lastStatus) {
    setLastStatus(status);
    if (lastStatus === 'offline' && status === 'online') setReconnects(reconnects + 1);
  }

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
  }, [api, attempt, reconnects]);

  // An outcome left over from an earlier attempt means this one is still loading.
  const settled = outcome?.attempt === attempt ? outcome : null;
  return {
    loading: settled === null,
    failed: settled !== null && settled.maps === null,
    maps: settled?.maps ?? [],
    retry: () => setAttempt((n) => n + 1),
  };
}
