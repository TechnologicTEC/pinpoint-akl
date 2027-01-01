import { defineConfig } from 'vitest/config';
import { loadStackEnv } from './server-tests/stackEnv.ts';

loadStackEnv();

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
