import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import local from './playwright.config.ts';

// Where the local stack listens. `npm run stack:up` writes it; the test workers inherit it.
const envFile = fileURLToPath(new URL('.env.stack', import.meta.url));
if (!existsSync(envFile)) throw new Error('No .env.stack: run `npm run stack:up` first.');
process.loadEnvFile(envFile);

const { API_URL, ANON_KEY } = process.env;
if (!API_URL || !ANON_KEY) throw new Error('.env.stack has no API_URL or ANON_KEY.');
// These tests empty the database they run on.
if (!['127.0.0.1', 'localhost'].includes(new URL(API_URL).hostname))
  throw new Error(`API_URL is ${API_URL}, which is not a stack on this computer.`);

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
