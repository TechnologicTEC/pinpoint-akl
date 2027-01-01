import { defineConfig } from '@playwright/test';
import local from './playwright.config.ts';
import { loadStackEnv } from './server-tests/stackEnv.ts';

const { API_URL, ANON_KEY } = loadStackEnv();

/** The real client against the local server. Everything else is as in playwright.config.ts. */
export default defineConfig({
  ...local,
  testDir: 'e2e-server',
  globalSetup: './e2e-server/global-setup.ts',
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: local.use!.baseURL,
    env: {
      VITE_MAPS_PROVIDER: 'mock',
      VITE_BACKEND: 'supabase',
      VITE_SUPABASE_URL: API_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: ANON_KEY,
    },
    reuseExistingServer: false,
  },
});
