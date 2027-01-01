// The way to the server. This is the only module that knows about supabase-js.
import type { SupabaseClient } from '@supabase/supabase-js';
import { GameError, type GameErrorCode } from '../lib/types';
import { camelize } from './camelize';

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
  ): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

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
};

function isServerCode(message: string): message is keyof typeof SERVER_CODES {
  return Object.hasOwn(SERVER_CODES, message);
}

/**
 * Calls the server's functions as a signed-in player, a guest when there is no session yet.
 * Every failure is a GameError.
 */
export function createRpcClient(supabase: AuthLike): RpcClient {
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

  return {
    async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
      try {
        await ensureSession();
        const { data, error } = await supabase.rpc(fn, args);
        if (error) {
          throw new GameError(isServerCode(error.message) ? error.message : 'server_unavailable');
        }
        return camelize<T>(data);
      } catch (error) {
        throw error instanceof GameError ? error : new GameError('server_unavailable');
      }
    },
  };
}

/**
 * The real client. supabase-js is about a third of the site's script, so it is fetched on first
 * use: a site with no server never downloads it.
 */
export function createSupabase(url: string, publishableKey: string): AuthLike {
  let loading: Promise<SupabaseClient> | null = null;

  function load(): Promise<SupabaseClient> {
    loading ??= import('@supabase/supabase-js')
      .then(({ createClient }) =>
        createClient(url, publishableKey, {
          // No session is read from the address: the site routes by its hash.
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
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
  };
}
