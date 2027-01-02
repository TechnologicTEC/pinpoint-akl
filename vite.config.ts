import { execFileSync } from 'node:child_process';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Leaves the commit that the site is built from in `commit.txt`, for the next deploy to compare. */
function commitFile(): Plugin {
  return {
    name: 'commit-file',
    apply: 'build',
    generateBundle() {
      let commit = '';
      try {
        commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: 'pipe' });
      } catch {
        // Built from a copy that is not a Git checkout. A deploy takes an empty file for unknown.
      }
      this.emitFile({ type: 'asset', fileName: 'commit.txt', source: commit.trim() });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), commitFile()],
  test: {
    environment: 'jsdom',
    pool: 'vmThreads', // one jsdom for each worker, with each test file still on its own
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
