import { describe, expect, it } from 'vitest';
import { mayFillPool, readConfig } from './config';

describe('readConfig', () => {
  it('defaults to the mock provider and local backend', () => {
    expect(readConfig({})).toEqual({
      mapsProvider: 'mock',
      backend: 'local',
      googleMapsApiKey: null,
      supabaseUrl: null,
      supabasePublishableKey: null,
    });
  });

  it('uses Google when a key is set', () => {
    expect(readConfig({ VITE_GOOGLE_MAPS_API_KEY: 'k' }).mapsProvider).toBe('google');
  });

  it('falls back to mock when Google is requested without a key', () => {
    expect(readConfig({ VITE_MAPS_PROVIDER: 'google' }).mapsProvider).toBe('mock');
  });

  it('honours an explicit mock provider even with a key', () => {
    expect(
      readConfig({ VITE_MAPS_PROVIDER: 'mock', VITE_GOOGLE_MAPS_API_KEY: 'k' }).mapsProvider,
    ).toBe('mock');
  });

  it('backend is supabase only with VITE_BACKEND=supabase, a URL and a publishable key', () => {
    const env = {
      VITE_BACKEND: 'supabase',
      VITE_SUPABASE_URL: 'u',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'k',
    };
    expect(readConfig(env)).toMatchObject({
      backend: 'supabase',
      supabaseUrl: 'u',
      supabasePublishableKey: 'k',
    });
    for (const name of Object.keys(env)) {
      expect(readConfig({ ...env, [name]: '' }).backend).toBe('local');
    }
  });

  it.each([
    ['google', 'https://abcdefgh.supabase.co', true],
    ['mock', 'https://abcdefgh.supabase.co', false],
    ['mock', 'https://localhost.example.com', false],
    ['mock', 'not an address', false],
    ['mock', null, false],
    ['mock', 'http://127.0.0.1:54321', true],
    ['mock', 'http://localhost:54321', true],
  ] as const)('with %s views, the pool on %s may be filled: %s', (mapsProvider, supabaseUrl, may) => {
    expect(mayFillPool({ mapsProvider, supabaseUrl })).toBe(may);
  });

  it('treats blank values as absent', () => {
    expect(readConfig({ VITE_GOOGLE_MAPS_API_KEY: '  ' }).googleMapsApiKey).toBeNull();
  });
});
