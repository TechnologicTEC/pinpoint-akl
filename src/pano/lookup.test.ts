import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanoTarget } from '../lib/types';

const seed = { lat: -36.8485, lng: 174.7633 };

const getPanorama = vi.fn<(request: unknown) => Promise<unknown>>();
const service = { getPanorama } as unknown as google.maps.StreetViewService;

type Panorama = { pano?: string; copyright?: string; links?: unknown[] };

function found({ pano = 'found-pano', copyright = '© 2027 Google', links = [{}] }: Panorama = {}) {
  return { data: { location: { pano }, copyright, links } };
}

// The Maps API rejects with an error whose code is the Street View status.
function failure(code: string) {
  return Object.assign(new Error(`STREETVIEW_GET_PANORAMA: ${code}`), { code });
}

// A rejected key is remembered for the life of the module, so each test gets a fresh one.
let lookup: typeof import('./lookup');

/** Runs a lookup to its end, through any waits, and returns the ID or the error. */
async function outcomeOf(target: PanoTarget, opts?: { retryDelayMs?: number }): Promise<unknown> {
  const outcome = lookup.lookupPanorama(service, target, opts).catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return outcome;
}

beforeEach(async () => {
  vi.resetModules();
  lookup = await import('./lookup');
  vi.useFakeTimers();
  getPanorama.mockReset().mockResolvedValue(found());
  vi.stubGlobal('google', {
    maps: {
      StreetViewSource: { DEFAULT: 'default', GOOGLE: 'google', OUTDOOR: 'outdoor' },
      StreetViewPreference: { BEST: 'best', NEAREST: 'nearest' },
      StreetViewStatus: { OK: 'OK', UNKNOWN_ERROR: 'UNKNOWN_ERROR', ZERO_RESULTS: 'ZERO_RESULTS' },
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.gm_authFailure;
});

describe('isOfficialPanorama', () => {
  const official = (data: object) =>
    lookup.isOfficialPanorama(data as google.maps.StreetViewPanoramaData);

  it('accepts a Google copyright with at least one link', () => {
    expect(official({ copyright: '© 2027 Google', links: [{}] })).toBe(true);
  });

  it.each([
    ['another copyright', { copyright: '© A. Photographer', links: [{}] }],
    ['no copyright', { links: [{}] }],
    ['an empty list of links', { copyright: '© 2027 Google', links: [] }],
    ['no list of links', { copyright: '© 2027 Google' }],
  ])('refuses %s', (_label, data) => {
    expect(official(data)).toBe(false);
  });
});

describe('lookupPanorama', () => {
  it('looks a position up within 50 m, in both sources, nearest first', async () => {
    expect(await outcomeOf(seed)).toBe('found-pano');
    expect(getPanorama.mock.calls).toEqual([
      [{ location: seed, radius: 50, sources: ['google', 'outdoor'], preference: 'nearest' }],
    ]);
    expect(lookup.SEED_RESOLVE_RADIUS_M).toBe(50);
  });

  it('lookupPanorama passes radiusM to the request', async () => {
    await lookup.lookupPanorama(service, seed, { radiusM: 25 });
    expect(getPanorama.mock.calls).toEqual([
      [{ location: seed, radius: 25, sources: ['google', 'outdoor'], preference: 'nearest' }],
    ]);
  });

  it('looks a panorama ID up by that ID alone', async () => {
    getPanorama.mockResolvedValue(found({ pano: 'abc' }));
    expect(await outcomeOf({ panoId: 'abc' })).toBe('abc');
    expect(getPanorama.mock.calls).toEqual([[{ pano: 'abc' }]]);
  });

  it.each<[string, PanoTarget, Panorama]>([
    ['a third-party panorama near a position', seed, { copyright: '© A. Photographer' }],
    ['a third-party panorama ID', { panoId: 'abc' }, { copyright: '© A. Photographer' }],
    ['a panorama with no links', seed, { links: [] }],
  ])('rejects %s as not_found', async (_label, target, panorama) => {
    getPanorama.mockResolvedValue(found(panorama));
    const error = await outcomeOf(target);
    expect(error).toMatchObject({ name: 'PanoError', kind: 'not_found' });
    expect(getPanorama).toHaveBeenCalledTimes(1);
  });

  it('rejects ZERO_RESULTS as not_found without a retry', async () => {
    getPanorama.mockRejectedValue(failure('ZERO_RESULTS'));
    const error = await outcomeOf(seed);
    expect(error).toMatchObject({ name: 'PanoError', kind: 'not_found' });
    expect(getPanorama).toHaveBeenCalledTimes(1);
  });

  it('rides out two unknown errors, waiting 400 ms and then 800 ms', async () => {
    getPanorama
      .mockRejectedValueOnce(failure('UNKNOWN_ERROR'))
      .mockRejectedValueOnce(failure('UNKNOWN_ERROR'));
    const result = lookup.lookupPanorama(service, seed);

    await vi.advanceTimersByTimeAsync(399);
    expect(getPanorama).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(getPanorama).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(799);
    expect(getPanorama).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);

    expect(await result).toBe('found-pano');
    expect(getPanorama).toHaveBeenCalledTimes(3);
  });

  it('gives up as provider_down after three unknown errors', async () => {
    getPanorama.mockRejectedValue(failure('UNKNOWN_ERROR'));
    const error = await outcomeOf(seed, { retryDelayMs: 10 });
    expect(error).toMatchObject({ name: 'PanoError', kind: 'provider_down' });
    expect(getPanorama).toHaveBeenCalledTimes(1 + lookup.LOOKUP_RETRIES);
    expect(getPanorama).toHaveBeenCalledTimes(3);
  });

  it('rejects any other failure as provider_down at once', async () => {
    getPanorama.mockRejectedValue(new Error('unexpected'));
    const error = await outcomeOf(seed);
    expect(error).toMatchObject({ name: 'PanoError', kind: 'provider_down' });
    expect(getPanorama).toHaveBeenCalledTimes(1);
  });

  it('stops retrying once Google has rejected the key', async () => {
    const release = lookup.watchKeyRejection(() => {});
    getPanorama.mockRejectedValue(failure('UNKNOWN_ERROR'));
    const outcome = lookup.lookupPanorama(service, seed).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);

    window.gm_authFailure?.();
    await vi.runAllTimersAsync();

    expect(await outcome).toMatchObject({ kind: 'provider_down' });
    expect(getPanorama).toHaveBeenCalledTimes(1);
    release();
  });
});

describe('watchKeyRejection', () => {
  it('tells the watcher and the handler that was there before', () => {
    const before = vi.fn();
    const watcher = vi.fn();
    window.gm_authFailure = before;
    lookup.watchKeyRejection(watcher);
    expect(lookup.isKeyRejected()).toBe(false);

    window.gm_authFailure();

    expect(watcher).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledTimes(1);
    expect(lookup.isKeyRejected()).toBe(true);
  });

  it.each([
    ['first in, first out', [0, 1]],
    ['last in, first out', [1, 0]],
  ])('puts the earlier handler back when two watchers leave %s', (_label, order) => {
    const before = vi.fn();
    const watchers = [vi.fn(), vi.fn()];
    window.gm_authFailure = before;
    const releases = watchers.map((watcher) => lookup.watchKeyRejection(watcher));

    releases[order[0]]();
    window.gm_authFailure();
    expect(watchers[order[0]]).not.toHaveBeenCalled();
    expect(watchers[order[1]]).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledTimes(1);

    releases[order[1]]();
    expect(window.gm_authFailure).toBe(before);
  });

  it('leaves a handler installed later in place', () => {
    const before = vi.fn();
    const watcher = vi.fn();
    window.gm_authFailure = before;
    const release = lookup.watchKeyRejection(watcher);
    const ours = window.gm_authFailure;
    const later = vi.fn(() => ours());
    window.gm_authFailure = later;

    release();
    expect(window.gm_authFailure).toBe(later);

    window.gm_authFailure();
    expect(watcher).not.toHaveBeenCalled();
    expect(before).toHaveBeenCalledTimes(1);
  });
});
