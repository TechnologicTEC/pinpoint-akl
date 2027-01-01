export type AppConfig = {
  mapsProvider: 'google' | 'mock';
  backend: 'local' | 'supabase';
  googleMapsApiKey: string | null;
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
};

export function readConfig(env: Record<string, string | undefined>): AppConfig {
  const read = (name: string) => env[name]?.trim() || null;
  const googleMapsApiKey = read('VITE_GOOGLE_MAPS_API_KEY');
  const supabaseUrl = read('VITE_SUPABASE_URL');
  const supabasePublishableKey = read('VITE_SUPABASE_PUBLISHABLE_KEY');

  return {
    mapsProvider: googleMapsApiKey && read('VITE_MAPS_PROVIDER') !== 'mock' ? 'google' : 'mock',
    backend:
      read('VITE_BACKEND') === 'supabase' && supabaseUrl && supabasePublishableKey
        ? 'supabase'
        : 'local',
    googleMapsApiKey,
    supabaseUrl,
    supabasePublishableKey,
  };
}

export const config: AppConfig = readConfig(import.meta.env);
