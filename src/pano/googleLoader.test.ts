import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const importLibrary = vi.hoisted(() => vi.fn<(name: string) => Promise<unknown>>());
const setOptions = vi.hoisted(() => vi.fn());
vi.mock('@googlemaps/js-api-loader', () => ({ importLibrary, setOptions }));

// The loader and the rejected key both last for the life of the page, so each test gets its own.
let loader: typeof import('./googleLoader');
let lookup: typeof import('./lookup');

beforeEach(async () => {
  vi.resetModules();
  importLibrary.mockReset().mockResolvedValue({});
  setOptions.mockReset();
  loader = await import('./googleLoader');
  lookup = await import('./lookup');
});

afterEach(() => {
  delete window.gm_authFailure;
});

describe('loadGoogleMaps', () => {
  it('loads each library once, however often it is asked', async () => {
    await Promise.all([loader.loadGoogleMaps('key'), loader.loadGoogleMaps('key')]);
    await loader.loadGoogleMaps('key');

    expect(setOptions).toHaveBeenCalledExactlyOnceWith({ key: 'key' });
    expect(importLibrary.mock.calls).toEqual([['maps'], ['streetView'], ['marker']]);
  });

  it('watches for a rejected key before the script loads', () => {
    const watching: boolean[] = [];
    importLibrary.mockImplementation(() => {
      watching.push(window.gm_authFailure !== undefined);
      return new Promise(() => {});
    });

    void loader.loadGoogleMaps('key');

    expect(watching).toEqual([true, true, true]);
  });

  it('remembers a key rejected with no panorama on screen', async () => {
    await loader.loadGoogleMaps('key'); // a summary loads the map alone
    expect(lookup.isKeyRejected()).toBe(false);

    window.gm_authFailure?.();

    expect(lookup.isKeyRejected()).toBe(true);
  });

  it('remembers a key rejected after the panorama that loaded the script has gone', async () => {
    const onRejected = vi.fn();
    const release = lookup.watchKeyRejection(onRejected);
    await loader.loadGoogleMaps('key');
    release();

    window.gm_authFailure?.();

    expect(lookup.isKeyRejected()).toBe(true);
    expect(onRejected).not.toHaveBeenCalled();
  });

  it('can be tried again after a failure', async () => {
    importLibrary.mockRejectedValueOnce(new Error('offline'));
    await expect(loader.loadGoogleMaps('key')).rejects.toThrow('offline');

    await expect(loader.loadGoogleMaps('key')).resolves.toBeUndefined();
    expect(setOptions).toHaveBeenCalledTimes(1);
  });
});
