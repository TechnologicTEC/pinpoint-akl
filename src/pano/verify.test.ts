import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const config = vi.hoisted(() => ({ mapsProvider: 'mock', googleMapsApiKey: 'test-key' }));
const loadGoogleMaps = vi.hoisted(() => vi.fn<(apiKey: string) => Promise<void>>());
vi.mock('../app/config', () => ({ config }));
vi.mock('./googleLoader', () => ({ loadGoogleMaps }));

const point = { lat: -36.848512, lng: 174.7633 };

const getPanorama = vi.fn<(request: unknown) => Promise<unknown>>();
const services = vi.fn();
class FakeService {
  getPanorama = getPanorama;
  constructor() {
    services();
  }
}

const found = (pano: string, copyright = '© 2027 Google') => ({
  data: { location: { pano }, copyright, links: [{}] },
});

const failure = (code: string) => Object.assign(new Error(code), { code });

// A rejected key is remembered for the life of the page, so each test gets fresh modules.
let verify: typeof import('./verify');

beforeEach(async () => {
  vi.resetModules();
  verify = await import('./verify');
  config.mapsProvider = 'google';
  loadGoogleMaps.mockReset().mockResolvedValue();
  getPanorama.mockReset().mockResolvedValue(found('found-pano'));
  services.mockReset();
  // No StreetViewPanorama and no Map: creating either would be charged for, and would throw here.
  vi.stubGlobal('google', {
    maps: {
      StreetViewService: FakeService,
      StreetViewSource: { GOOGLE: 'google', OUTDOOR: 'outdoor' },
      StreetViewPreference: { NEAREST: 'nearest' },
      StreetViewStatus: { UNKNOWN_ERROR: 'UNKNOWN_ERROR', ZERO_RESULTS: 'ZERO_RESULTS' },
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete window.gm_authFailure;
});

describe('the mock verifier', () => {
  test('the mock verifier returns an id for most points and null for a latitude whose sixth decimal is 0', async () => {
    config.mapsProvider = 'mock';
    const check = await verify.createVerifier();

    expect(await check(point)).toBe('mock--36.848512,174.763300');
    expect(await check({ lat: -36.84851, lng: 174.7633 })).toBeNull();
    expect(await check({ lat: -36.848519, lng: 174.7 })).toBe('mock--36.848519,174.700000');
    expect(loadGoogleMaps).not.toHaveBeenCalled();
  });
});

describe('the Google verifier', () => {
  test('looks within 25 m with one service, and gives the ID of an official panorama', async () => {
    const check = await verify.createVerifier();

    expect(await check(point)).toBe('found-pano');
    await check({ lat: -36.9, lng: 174.8 });

    expect(verify.POOL_VERIFY_RADIUS_M).toBe(25);
    expect(loadGoogleMaps).toHaveBeenCalledExactlyOnceWith('test-key');
    expect(services).toHaveBeenCalledTimes(1);
    expect(getPanorama.mock.calls[0]).toEqual([
      { location: point, radius: 25, sources: ['google', 'outdoor'], preference: 'nearest' },
    ]);
  });

  test('gives null where there is no panorama, and where the only one is not official', async () => {
    const check = await verify.createVerifier();

    getPanorama.mockRejectedValueOnce(failure('ZERO_RESULTS'));
    expect(await check(point)).toBeNull();
    getPanorama.mockResolvedValueOnce(found('sphere', '© A. Photographer'));
    expect(await check(point)).toBeNull();
  });

  test('rejects as provider_down when Street View fails', async () => {
    const check = await verify.createVerifier();
    getPanorama.mockRejectedValue(failure('OVER_QUERY_LIMIT'));
    await expect(check(point)).rejects.toMatchObject({ name: 'PanoError', kind: 'provider_down' });
  });

  test('rejects as provider_down when the Maps script does not load', async () => {
    loadGoogleMaps.mockRejectedValue(new Error('offline'));
    await expect(verify.createVerifier()).rejects.toMatchObject({
      name: 'PanoError',
      kind: 'provider_down',
    });
  });

  // Google's methods do nothing once it has rejected the key, so the lookup would never end.
  test('gives up a lookup under way when Google rejects the key', async () => {
    const check = await verify.createVerifier();
    getPanorama.mockReturnValue(new Promise(() => {}));
    const outcome = check(point).catch((error: unknown) => error);

    window.gm_authFailure?.();

    expect(await outcome).toMatchObject({ name: 'PanoError', kind: 'provider_down' });
    await expect(check(point)).rejects.toMatchObject({ kind: 'provider_down' });
    expect(getPanorama).toHaveBeenCalledTimes(1);
  });

  test('stops watching for a rejected key when a lookup ends', async () => {
    const check = await verify.createVerifier();
    await check(point);
    expect(window.gm_authFailure).toBeUndefined();
  });
});
