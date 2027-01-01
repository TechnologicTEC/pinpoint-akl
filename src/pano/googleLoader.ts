import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { watchKeyRejection } from './lookup';

declare global {
  interface Window {
    // Google calls this when the key is rejected or billing is off.
    gm_authFailure?: () => void;
  }
}

let optionsSet = false;
let loading: Promise<void> | null = null;

// Loads the Maps script once for the whole page. A failed load can be tried again.
export function loadGoogleMaps(apiKey: string): Promise<void> {
  if (!optionsSet) {
    // Google reports a rejected key once, whatever is on screen by then. This watcher is never
    // released, so the report is always recorded.
    watchKeyRejection(() => {});
    setOptions({ key: apiKey });
    optionsSet = true;
  }
  loading ??= Promise.all([
    importLibrary('maps'),
    importLibrary('streetView'),
    importLibrary('marker'),
  ]).then(
    () => undefined,
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}
