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

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/**
 * Whether this copy of the site may save checked places to its server. With sample views the checks
 * are made up, which will do only for a test server on this computer. This goes for the pool and for
 * the maps that players make.
 */
export function mayFillPool({
  mapsProvider,
  supabaseUrl,
}: Pick<AppConfig, 'mapsProvider' | 'supabaseUrl'>): boolean {
  if (mapsProvider === 'google') return true;
  if (!supabaseUrl || !URL.canParse(supabaseUrl)) return false;
  return LOCAL_HOSTS.includes(new URL(supabaseUrl).hostname);
}

export const config: AppConfig = readConfig(import.meta.env);
