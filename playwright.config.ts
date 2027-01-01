import { defineConfig, devices } from '@playwright/test';

const ADDRESS = 'http://localhost:4173';

// Set where a Chromium is already installed, so that Playwright needs none of its own.
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: ADDRESS,
    trace: 'off',
    launchOptions: { executablePath },
  },
  projects: [
    {
      name: 'desktop',
      // Tests tagged @phone are about the narrow touch layout.
      grepInvert: /@phone/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'phone',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: {
    // The tests run against a production build with the sample views and games kept in the browser,
    // whatever the shell or a .env file says. They never reach Google or a server.
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: ADDRESS,
    env: { VITE_MAPS_PROVIDER: 'mock', VITE_BACKEND: 'local' },
    reuseExistingServer: false,
  },
});
