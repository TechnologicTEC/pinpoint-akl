import { config } from '../app/config';
import type { OnlineApi } from '../lib/onlineTypes';
import type { PartyApi } from '../lib/partyTypes';
import type { GameApi } from '../lib/types';
import type { AccountApi } from '../online/account';
import { createAccountApi } from '../online/accountApi';
import { createRpcClient, createSupabase } from '../online/client';
import { takeGoogleReturn } from '../online/googleReturn';
import { createPartyApi } from '../online/partyApi';
import { createLobbyChannels } from '../online/realtime';
import { createServerLink } from '../online/serverLink';
import { createSupabaseApi } from '../online/supabaseApi';
import { createHybridApi } from './hybridApi';
import { createLocalApi, type LocalApiDeps } from './localApi';

type SiteStorage = LocalApiDeps['storage'] & Pick<Storage, 'removeItem'>;

/** A stand-in that forgets everything when the page is closed. */
function memoryStorage(): SiteStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

/** The browser's own storage, or the stand-in when the browser has none or refuses to give it. */
function browserStorage(): SiteStorage {
  try {
    // Some private modes throw on this read.
    return window.localStorage ?? memoryStorage();
  } catch {
    return memoryStorage();
  }
}

const storage = browserStorage();

const local = createLocalApi({
  storage,
  now: Date.now,
  random: Math.random,
});

/** What finds the server out of reach, or answering, says so here. */
export const serverLink = createServerLink();

// The config says 'supabase' only when it has both the address and the key.
const supabase =
  config.backend === 'supabase'
    ? createSupabase(config.supabaseUrl!, config.supabasePublishableKey!)
    : null;

const googleAccount =
  supabase &&
  createAccountApi({
    auth: supabase.auth,
    url: config.supabaseUrl!,
    publishableKey: config.supabasePublishableKey!,
    storage,
    location: window.location,
    returned: takeGoogleReturn(window.location, window.history),
  });

/** Keeping a guest's progress with Google, or null when no server is configured. */
export const account: AccountApi | null = googleAccount;

const newPlayerListeners = new Set<() => void>();

/** Hears when the player has become a new guest. Returns the way to stop listening. */
export function watchNewPlayer(listener: () => void): () => void {
  newPlayerListeners.add(listener);
  return () => void newPlayerListeners.delete(listener);
}

// One for everything, so that only one guest is signed in.
const client =
  supabase &&
  createRpcClient(supabase, {
    onAnswer: () => serverLink.report(true),
    before: googleAccount?.back,
    onNewPlayer: () => newPlayerListeners.forEach((tell) => tell()),
  });
const server = client && createSupabaseApi(client);

export const api: GameApi = server ? createHybridApi({ server, local, link: serverLink }) : local;

/** The features that need the server, or null when none is configured. */
export const online: OnlineApi | null = server;

/** Live multiplayer, or null when no server is configured. */
export const party: PartyApi | null =
  supabase && client && createPartyApi(client, createLobbyChannels(supabase.load));
