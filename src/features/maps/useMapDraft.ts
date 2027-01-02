import { useCallback, useEffect, useRef, useState } from 'react';
import { getMap } from '../../data/maps';
import { boundsContains, haversineM } from '../../lib/geo';
import type { Badge, CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import { GameError, PanoError, type LatLng, type MapPlace } from '../../lib/types';
import { createVerifier } from '../../pano';
import {
  findTextProblem,
  mapErrorText,
  MAX_PLACES,
  PLACE_GAP_M,
  refusedTextProblem,
  tidyText,
  type MapText,
  type TextProblem,
} from './mapText';

/** Every place has to be inside All Auckland, so the editor shows all of it. */
export const EDITOR_BOUNDS = getMap('auckland')!.bounds;

export type Notice = { kind: 'status' | 'problem'; text: string } | null;
type Work = 'removing' | 'saving' | 'publishing' | 'deleting';

const problem = (text: string): Notice => ({ kind: 'problem', text });
const said = (text: string): Notice => ({ kind: 'status', text });

const hasCode = (error: unknown, code: GameError['code']) =>
  error instanceof GameError && error.code === code;

const textOf = ({ name, description }: CommunityMap): MapText => ({ name, description });

/** Why a place cannot be added there, as far as can be told without asking anyone. */
function refusalFor(at: LatLng, places: MapPlace[]): GameError | null {
  if (!boundsContains(EDITOR_BOUNDS, at)) return new GameError('invalid_place');
  if (places.length >= MAX_PLACES) return new GameError('map_full');
  if (places.some((place) => haversineM(place, at) < PLACE_GAP_M)) {
    return new GameError('place_too_close');
  }
  return null;
}

function placeProblem(error: unknown): string {
  if (error instanceof PanoError) return 'Street View isn’t answering. Try again later.';
  if (hasCode(error, 'rate_limited')) {
    return 'You can add 1,000 new places in a day, and that’s all of them. Try again tomorrow.';
  }
  return mapErrorText(error);
}

const publishedText = (badges: Badge[]) =>
  [
    'Published. Your map is on the list, and anyone with the link can play it.',
    ...badges.map(({ name }) => `New badge: ${name}.`),
  ].join(' ');

/** One of the player's own maps, and everything that its editor does to it. */
export function useMapDraft(api: OnlineApi, slug: string, makeVerifier = createVerifier) {
  const [status, setStatus] = useState<'loading' | 'unknown' | 'failed' | 'ready'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [map, setMap] = useState<CommunityMap | null>(null);
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [text, setText] = useState<MapText>({ name: '', description: '' });

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pin, setPin] = useState<LatLng | null>(null); // where a place is being added
  const [placeNotice, setPlaceNotice] = useState<Notice>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [textProblem, setTextProblem] = useState<TextProblem | null>(null);

  const picking = useRef(false);
  const working = useRef(false);
  const verifier = useRef<ReturnType<typeof createVerifier> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Takes the map as the server has it, and what its fields start from. */
  const take = useCallback((now: CommunityMap) => {
    setMap(now);
    setText(textOf(now));
  }, []);

  useEffect(() => {
    let current = true;
    api.getMapDraft(slug).then(
      (draft) => {
        if (!current) return;
        take(draft.map);
        setPlaces(draft.places);
        setStatus('ready');
      },
      (error: unknown) => {
        if (!current) return;
        const notTheirs = hasCode(error, 'unknown_map') || hasCode(error, 'not_allowed');
        // A failure to look again leaves what is already on the page.
        setStatus((had) => (notTheirs ? 'unknown' : had === 'ready' ? had : 'failed'));
      },
    );
    return () => {
      current = false;
    };
  }, [api, slug, attempt, take]);

  const lookAgain = () => setAttempt((count) => count + 1);

  /** Another tab may have published the map or deleted it. */
  function heed(error: unknown) {
    if (hasCode(error, 'map_published') || hasCode(error, 'unknown_map')) lookAgain();
  }

  /** Checks a spot for Street View and adds it to the map. One at a time: others are ignored. */
  async function pick(at: LatLng) {
    if (picking.current || !map || map.published) return;
    const refusal = refusalFor(at, places);
    if (refusal) return setPlaceNotice(problem(placeProblem(refusal)));

    picking.current = true;
    setPin(at);
    setPlaceNotice(said('Checking for Street View…'));
    try {
      verifier.current ??= makeVerifier();
      const verify = await verifier.current;
      const panoId = await verify(at);
      if (!mounted.current) return;
      if (panoId === null) {
        setPlaceNotice(problem('No Street View within 25 m of that spot. Try closer to a road.'));
      } else {
        const { place, locationCount } = await api.addMapPlace(slug, at, panoId);
        setPlaces((had) => [...had, place]);
        setMap((had) => had && { ...had, locationCount });
        setSelectedId(place.id);
        setPlaceNotice(said('Place added.'));
      }
    } catch (error) {
      if (error instanceof PanoError) verifier.current = null; // the next pick starts afresh
      setPlaceNotice(problem(placeProblem(error)));
      heed(error);
    } finally {
      picking.current = false;
      setPin(null);
    }
  }

  /** Does one thing at a time. Resolves to whether it worked, with the page still open. */
  async function run(
    what: Work,
    task: () => Promise<void>,
    tell: (notice: Notice) => void = setNotice,
  ): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setWork(what);
    tell(null);
    setTextProblem(null);
    try {
      await task();
      return mounted.current;
    } catch (error) {
      if (hasCode(error, 'invalid_name') && map) {
        setTextProblem(refusedTextProblem(tidied(), textOf(map)));
      } else {
        tell(problem(mapErrorText(error)));
        heed(error);
      }
      return false;
    } finally {
      working.current = false;
      setWork(null);
    }
  }

  const tidied = (): MapText => ({
    name: tidyText(text.name),
    description: tidyText(text.description),
  });

  /** What has been typed since it was sent stays in the fields. */
  async function sendText() {
    const { name, description } = tidied();
    const now = await api.updateMap(slug, name, description);
    setMap(now);
    setText((typed) => (typed === text ? textOf(now) : typed));
  }

  /** Whether the fields can be sent. If not, says so under the one that is wrong. */
  function textIsFine(): boolean {
    const found = findTextProblem(tidied());
    setTextProblem(found);
    if (found) setNotice(null);
    return !found;
  }

  function save() {
    if (!textIsFine()) return;
    void run('saving', async () => {
      await sendText();
      setNotice(said('Saved.'));
    });
  }

  /** Puts the map on the list, with the name and description that are in the fields. */
  function publish() {
    if (!map || !textIsFine()) return;
    void run('publishing', async () => {
      const { name, description } = tidied();
      if (name !== map.name || description !== map.description) await sendText();
      const published = await api.publishMap(slug, true);
      take(published.map);
      setNotice(said(publishedText(published.newBadges)));
    });
  }

  function unpublish() {
    void run('publishing', async () => {
      take((await api.publishMap(slug, false)).map);
      setNotice(said('Your map is off the list. Only you can see it now.'));
    });
  }

  function remove(id: number) {
    void run(
      'removing',
      async () => {
        const { locationCount } = await api.removeMapPlace(slug, id);
        setPlaces((had) => had.filter((place) => place.id !== id));
        setMap((had) => had && { ...had, locationCount });
        setSelectedId((had) => (had === id ? null : had));
        setPlaceNotice(said('Place removed.'));
      },
      setPlaceNotice,
    );
  }

  return {
    status,
    map,
    places,
    text,
    selectedId,
    pin,
    placeNotice,
    work,
    notice,
    textProblem,
    reload() {
      setStatus('loading');
      lookAgain();
    },
    setText(now: MapText) {
      setText(now);
      setTextProblem(null);
      setNotice(null);
    },
    select: setSelectedId,
    pick,
    save,
    publish,
    unpublish,
    remove,
    /** Resolves to whether the map has gone, and the page should too. */
    deleteMap: () => run('deleting', () => api.deleteMap(slug)),
  };
}
