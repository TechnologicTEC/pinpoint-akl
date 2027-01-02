import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useApi } from '../../api/context';
import { getMap } from '../../data/maps';
import type { CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import { GameError, type MapInfo } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { focusHeading } from '../../ui';
import { DEFAULT_MAP_SLUG } from './useStartGame';

type Outcome = { attempt: number; maps: MapInfo[] | null };

/**
 * Loads the list of maps, and again once the site is online if the one it has was made without the
 * server, as no map is online in that one. Until the new one arrives the old one stays. `retry` asks
 * again after a failure.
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
    const madeWithout = outcome?.maps?.every((map) => !map.online) ?? false;
    if (status === 'online' && (lastStatus === 'offline' || madeWithout)) {
      setReconnects(reconnects + 1);
    }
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
    retry() {
      setAttempt((n) => n + 1);
      focusHeading(); // the button that was pressed goes at once
    },
  };
}

/** The server, if it is there and has community maps: one that does gives every player a rating. */
function useMapServer(): OnlineApi | null {
  const online = useOnline();
  return online.status === 'online' && online.profile.rating !== undefined ? online.api : null;
}

/** 'by Tūī', for under a community map's name. */
export function makerLine({ author }: CommunityMap): string {
  return author ? `by ${author.nickname}` : 'by a past player';
}

export type SentMap =
  | { status: 'none' | 'loading' | 'gone' }
  | { status: 'ready'; map: CommunityMap }
  // `retry` is null where asking again would not help.
  | { status: 'failed'; retry: (() => void) | null };

/** The community map with this slug. There is none to fetch for an official map's slug, or for null. */
function useCommunityMap(slug: string | null): SentMap {
  const online = useOnline();
  const api = useMapServer();
  const wanted = slug !== null && !getMap(slug) ? slug : null;
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<{ request: string; result: SentMap } | null>(null);
  const request = `${wanted} ${attempt}`;

  useEffect(() => {
    if (wanted === null || !api) return;
    let current = true;
    const settle = (result: SentMap) => {
      if (current) setOutcome({ request, result });
    };
    api.getMap(wanted).then(
      // One that is published but has too few places left that work cannot be played either.
      (map) => settle(map.online ? { status: 'ready', map } : { status: 'gone' }),
      (error: unknown) => {
        const unknown = error instanceof GameError && error.code === 'unknown_map';
        settle(unknown ? { status: 'gone' } : { status: 'failed', retry: null });
      },
    );
    return () => {
      current = false;
    };
  }, [api, wanted, request]);

  if (wanted === null) return { status: 'none' };
  const result = outcome?.request === request ? outcome.result : null;
  if (result && result.status !== 'failed') return result;
  if (result) {
    return {
      status: 'failed',
      retry() {
        setAttempt((n) => n + 1);
        focusHeading();
      },
    };
  }
  if (api || online.status === 'connecting') return { status: 'loading' };
  // With no server, or an old one. The site says elsewhere how to reach a server that is lost.
  return { status: 'failed', retry: null };
}

/**
 * Which map is chosen out of `maps`, for a picker. A link to the picker can name one, in the address
 * (`?map=`) or the router's state. If that is a community map it comes before the others.
 */
export function useMapChoice(maps: MapInfo[]) {
  const [params] = useSearchParams();
  const state = useLocation().state as { mapSlug?: string } | null;
  const named = params.get('map') ?? state?.mapSlug ?? null;
  // Coming to the page again with nothing named leaves everything as it was.
  const [sentSlug, setSentSlug] = useState(named);
  const [chosenSlug, setChosenSlug] = useState(named ?? DEFAULT_MAP_SLUG);
  if (named !== null && named !== sentSlug) {
    setSentSlug(named);
    setChosenSlug(named);
  }

  const sent = useCommunityMap(sentSlug);
  const choices = sent.status === 'ready' ? [sent.map, ...maps] : maps;
  const waiting = sent.status === 'loading' && chosenSlug === sentSlug;
  const selected = waiting
    ? undefined
    : (choices.find((map) => map.slug === chosenSlug) ?? choices[0]);

  return { sent, selected, choose: setChosenSlug };
}

/** The player's own maps that can be played. A server from before community maps has none. */
export function useMyMaps(): { maps: CommunityMap[]; failed: boolean } {
  const api = useMapServer();
  const [maps, setMaps] = useState<CommunityMap[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!api) return;
    let current = true;
    api.myMaps().then(
      (all) => {
        if (!current) return;
        setMaps(all.filter((map) => map.published && map.online));
        setFailed(false);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [api]);

  return { maps, failed };
}
