// The way to the server. This is the only module that knows about supabase-js.
import type { SupabaseClient } from '@supabase/supabase-js';
import { GameError, type GameErrorCode } from '../lib/types';
import { camelize } from './camelize';
import type { SupabaseLike } from './realtime';

export type RpcClient = { rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> };

/** The parts of a Supabase client that are used here. */
export type AuthLike = {
  auth: {
    getSession(): Promise<{
      data: { session: unknown | null };
      error?: { message: string } | null;
    }>;
    signInAnonymously(): Promise<{ error: { message: string } | null }>;
  };
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{
    data: unknown;
    error: { message: string; code?: string } | null;
    status?: number;
  }>;
};

// A server that takes longer than this counts as out of reach. The owner's pool page sends big
// batches, and is better off waiting.
const CALL_LIMIT_MS = 8_000;
const ADMIN_CALL_LIMIT_MS = 60_000;

// The codes the server's functions fail with, each as the message of its error. A Record, so
// that a new GameErrorCode cannot be left out.
const SERVER_CODES: Record<Exclude<GameErrorCode, 'server_unavailable'>, true> = {
  not_signed_in: true,
  unknown_map: true,
  unknown_game: true,
  invalid_settings: true,
  wrong_round: true,
  game_finished: true,
  game_not_finished: true,
  no_locations: true,
  invalid_guess: true,
  unknown_challenge: true,
  already_played: true,
  not_allowed: true,
  invalid_nickname: true,
  nickname_taken: true,
  rate_limited: true,
  unknown_lobby: true,
  lobby_full: true,
  not_host: true,
  not_in_lobby: true,
  match_running: true,
  not_enough_players: true,
  too_many_players: true,
  bad_teams: true,
  unknown_match: true,
  not_in_match: true,
  already_guessed: true,
  round_over: true,
  server_full: true,
  unknown_player: true,
  too_many_friends: true,
  invalid_name: true,
  invalid_place: true,
  place_too_close: true,
  map_full: true,
  not_enough_places: true,
  map_published: true,
};

function isServerCode(message: string): message is keyof typeof SERVER_CODES {
  return Object.hasOwn(SERVER_CODES, message);
}

/** Settles as `work` does, or fails once it has taken `limitMs`. */
function within<T>(limitMs: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new GameError('server_unavailable', `No answer in ${limitMs} ms`)),
      limitMs,
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * Calls the server's functions as a signed-in player, a guest when there is no session yet.
 * Every failure is a GameError. `onAnswer` is told each time the server answers a call.
 */
export function createRpcClient(supabase: AuthLike, onAnswer?: () => void): RpcClient {
  // Shared by the calls that start together, so that only one guest is signed in.
  let session: Promise<void> | null = null;

  async function signIn(): Promise<void> {
    const stored = await supabase.auth.getSession();
    if (stored.data.session) return;
    // An error here means there is a session that could not be refreshed just now. Signing in
    // would put a new guest in its place, and that player's games would be lost to them.
    if (stored.error) throw new GameError('server_unavailable', stored.error.message);
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw new GameError('server_unavailable', error.message);
  }

  function ensureSession(): Promise<void> {
    session ??= signIn().catch((error: unknown) => {
      session = null; // the next call tries again
      throw error;
    });
    return session;
  }

  async function call(fn: string, args?: Record<string, unknown>) {
    const signedIn = ensureSession();
    await signedIn;
    const answer = await supabase.rpc(fn, args);
    // supabase-js drops a session that the server rejects, and then calls as nobody. Permission
    // denied (42501) is what nobody gets, and nothing has been done, so the call can be repeated.
    if (answer.error?.code !== '42501' && answer.status !== 401) return answer;
    if (session === signedIn) session = null;
    await ensureSession();
    return supabase.rpc(fn, args);
  }

  return {
    async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
      const limitMs = fn.startsWith('admin_') ? ADMIN_CALL_LIMIT_MS : CALL_LIMIT_MS;
      try {
        const { data, error } = await within(limitMs, call(fn, args));
        if (error && !isServerCode(error.message)) throw new GameError('server_unavailable');
        onAnswer?.();
        if (error) throw new GameError(error.message as GameErrorCode);
        return camelize<T>(data);
      } catch (error) {
        throw error instanceof GameError ? error : new GameError('server_unavailable');
      }
    },
  };
}

/**
 * Ends a request that has no answer in time. Without it, one that hangs would hold up every sign-in
 * after it, as supabase-js does those one at a time.
 */
const fetchWithin: typeof fetch = (input, init) => {
  const limitMs = String(input).includes('/rpc/admin_') ? ADMIN_CALL_LIMIT_MS : CALL_LIMIT_MS;
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(limitMs) });
};

/**
 * The real client. supabase-js is about a third of the site's script, so it is fetched on first
 * use: a site with no server never downloads it. `load` gives the client itself, for the lobby
 * channels.
 */
export function createSupabase(
  url: string,
  publishableKey: string,
): AuthLike & { load(): Promise<SupabaseLike> } {
  let loading: Promise<SupabaseClient> | null = null;

  function load(): Promise<SupabaseClient> {
    loading ??= import('@supabase/supabase-js')
      .then(({ createClient }) =>
        createClient(url, publishableKey, {
          // No session is read from the address: the site routes by its hash.
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
          global: { fetch: fetchWithin },
        }),
      )
      .catch((error: unknown) => {
        loading = null; // the next call tries again
        throw error;
      });
    return loading;
  }

  return {
    auth: {
      getSession: async () => (await load()).auth.getSession(),
      signInAnonymously: async () => (await load()).auth.signInAnonymously(),
    },
    rpc: async (fn, args) => (await load()).rpc(fn, args),
    load,
  };
}
