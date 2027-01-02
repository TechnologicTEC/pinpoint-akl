import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi } from '../../lib/onlineTypes';
import { GameError, PanoError, type LatLng, type MapPlace } from '../../lib/types';
import { deferred, fakeOnline } from '../../test/helpers';
import { draftMap, mapPlace, mapPlaces } from './testMaps';
import { useMapDraft } from './useMapDraft';

const SPOT = { lat: -36.85, lng: 174.76 };
const NEARBY = { lat: -36.8501, lng: 174.76 }; // about 11 m away

async function open(
  overrides: Partial<OnlineApi> = {},
  {
    places = [] as MapPlace[],
    verify = vi.fn<(at: LatLng) => Promise<string | null>>().mockResolvedValue('pano-1'),
    map = draftMap(),
  } = {},
) {
  const addMapPlace = vi
    .fn<OnlineApi['addMapPlace']>()
    .mockImplementation(async (_slug, at) => ({
      place: mapPlace(99, at),
      locationCount: places.length + 1,
    }));
  const getMapDraft = vi.fn<OnlineApi['getMapDraft']>().mockResolvedValue({ map, places });
  const api = fakeOnline({ getMapDraft, addMapPlace, ...overrides });
  const makeVerifier = vi.fn(async () => verify);
  const hook = renderHook(() => useMapDraft(api, 'abcd2345', makeVerifier));
  await waitFor(() => expect(hook.result.current.status).toBe('ready'));
  return { ...hook, addMapPlace, getMapDraft, makeVerifier, verify };
}

describe('useMapDraft', () => {
  it('makes one check of two quick clicks', async () => {
    const answer = deferred<string | null>();
    const verify = vi.fn(() => answer.promise);
    const { result, addMapPlace } = await open({}, { verify });

    await act(async () => {
      void result.current.pick(SPOT);
      void result.current.pick({ lat: -36.9, lng: 174.8 });
    });
    expect(result.current.pin).toEqual(SPOT);
    await act(async () => answer.resolve('pano-1'));

    expect(verify).toHaveBeenCalledExactlyOnceWith(SPOT);
    expect(addMapPlace).toHaveBeenCalledExactlyOnceWith('abcd2345', SPOT, 'pano-1');
    expect(result.current.pin).toBeNull();
    expect(result.current.places).toHaveLength(1);
  });

  it('makes one verifier, and another only after Street View has failed', async () => {
    const verify = vi
      .fn<(at: LatLng) => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new PanoError('provider_down'))
      .mockResolvedValue(null);
    const { result, makeVerifier } = await open({}, { verify });

    for (let click = 0; click < 2; click += 1) await act(async () => result.current.pick(SPOT));
    expect(makeVerifier).toHaveBeenCalledTimes(1);
    expect(result.current.placeNotice).toEqual({
      kind: 'problem',
      text: 'Street View isn’t answering. Try again later.',
    });

    await act(async () => result.current.pick(SPOT));
    expect(makeVerifier).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['outside Auckland', { lat: -41.3, lng: 174.8 }, [], /inside Auckland/],
    ['within 30 m of another', NEARBY, [mapPlace(1, SPOT)], /within 30 m/],
    ['on a full map', SPOT, mapPlaces(500), /500 places/],
  ])('turns down a spot %s without a check', async (_what, at, places, text) => {
    const { result, verify } = await open({}, { places });

    await act(async () => result.current.pick(at));

    expect(result.current.placeNotice?.text).toMatch(text);
    expect(verify).not.toHaveBeenCalled();
  });

  it('saves nothing for a player who has left the page during the check', async () => {
    const answer = deferred<string | null>();
    const { result, addMapPlace, unmount } = await open({}, { verify: vi.fn(() => answer.promise) });
    await act(async () => void result.current.pick(SPOT));

    unmount();
    await act(async () => answer.resolve('pano-1'));

    expect(addMapPlace).not.toHaveBeenCalled();
  });

  it('looks at the map again when it turns out to have been published elsewhere', async () => {
    const { result, getMapDraft } = await open({
      addMapPlace: () => Promise.reject(new GameError('map_published')),
    });
    getMapDraft.mockResolvedValue({ map: draftMap({ published: true }), places: [] });

    await act(async () => result.current.pick(SPOT));

    await waitFor(() => expect(result.current.map?.published).toBe(true));
    expect(result.current.placeNotice?.text).toMatch(/Take the map off the list/);
  });

  it('says when a day’s places have run out', async () => {
    const { result } = await open({
      addMapPlace: () => Promise.reject(new GameError('rate_limited')),
    });
    await act(async () => result.current.pick(SPOT));
    expect(result.current.placeNotice?.text).toMatch(/1,000 new places in a day/);
  });
});
