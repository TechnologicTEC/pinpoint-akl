import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Where the local stack listens. `npm run stack:up` writes it; the test workers inherit it.
const envFile = fileURLToPath(new URL('.env.stack', import.meta.url));
if (!existsSync(envFile)) throw new Error('No .env.stack: run `npm run stack:up` first.');
process.loadEnvFile(envFile);

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server-tests/**/*.test.ts'],
    globalSetup: ['server-tests/globalSetup.ts'],
    fileParallelism: false, // every file shares one database
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
