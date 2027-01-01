import type { GameApi } from '../lib/types';
import { createLocalApi, type LocalApiDeps } from './localApi';

type GameStorage = LocalApiDeps['storage'];

/** A stand-in that forgets everything when the page is closed. */
function memoryStorage(): GameStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

/** The browser's own storage, or the stand-in when the browser has none or refuses to give it. */
function browserStorage(): GameStorage {
  try {
    // Some private modes throw on this read.
    return window.localStorage ?? memoryStorage();
  } catch {
    return memoryStorage();
  }
}

export const api: GameApi = createLocalApi({
  storage: browserStorage(),
  now: Date.now,
  random: Math.random,
});
