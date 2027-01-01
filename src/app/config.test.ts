import { describe, expect, it } from 'vitest';
import { readConfig } from './config';

describe('readConfig', () => {
  it('defaults to the mock provider and local backend', () => {
    expect(readConfig({})).toEqual({
      mapsProvider: 'mock',
      backend: 'local',
      googleMapsApiKey: null,
      supabaseUrl: null,
      supabaseAnonKey: null,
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

  it('uses Supabase only when both the URL and key are set', () => {
    expect(readConfig({ VITE_BACKEND: 'supabase' }).backend).toBe('local');
    expect(
      readConfig({
        VITE_BACKEND: 'supabase',
        VITE_SUPABASE_URL: 'u',
        VITE_SUPABASE_ANON_KEY: 'a',
      }).backend,
    ).toBe('supabase');
  });

  it('treats blank values as absent', () => {
    expect(readConfig({ VITE_GOOGLE_MAPS_API_KEY: '  ' }).googleMapsApiKey).toBeNull();
  });
});
