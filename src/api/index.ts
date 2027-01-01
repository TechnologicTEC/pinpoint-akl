import { config } from '../app/config';
import type { OnlineApi } from '../lib/onlineTypes';
import type { GameApi } from '../lib/types';
import { createRpcClient, createSupabase } from '../online/client';
import { createServerLink } from '../online/serverLink';
import { createSupabaseApi } from '../online/supabaseApi';
import { createHybridApi } from './hybridApi';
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

const local = createLocalApi({
  storage: browserStorage(),
  now: Date.now,
  random: Math.random,
});

/** What finds the server out of reach, or answering, says so here. */
export const serverLink = createServerLink();

// The config says 'supabase' only when it has both the address and the key.
const server =
  config.backend === 'supabase'
    ? createSupabaseApi(
        createRpcClient(createSupabase(config.supabaseUrl!, config.supabasePublishableKey!), () =>
          serverLink.report(true),
        ),
      )
    : null;

export const api: GameApi = server ? createHybridApi({ server, local, link: serverLink }) : local;

/** The features that need the server, or null when none is configured. */
export const online: OnlineApi | null = server;
