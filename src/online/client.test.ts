import { describe, expect, it, vi } from 'vitest';
import { GameError, type GameErrorCode } from '../lib/types';
import { deferred } from '../test/helpers';
import { createRpcClient, createSupabase, type AuthLike } from './client';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

/** A Supabase stand-in with no stored session, where signing in and every call succeed. */
function fakeSupabase() {
  const getSession = vi
    .fn<AuthLike['auth']['getSession']>()
    .mockResolvedValue({ data: { session: null } });
  const signInAnonymously = vi
    .fn<AuthLike['auth']['signInAnonymously']>()
    .mockResolvedValue({ error: null });
  const rpc = vi.fn<AuthLike['rpc']>().mockResolvedValue({ data: true, error: null });
  const supabase: AuthLike = { auth: { getSession, signInAnonymously }, rpc };
  return { supabase, getSession, signInAnonymously, rpc };
}

async function expectGameError(promise: Promise<unknown>, code: GameErrorCode): Promise<void> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(GameError);
  expect((error as GameError).code).toBe(code);
}

describe('createRpcClient', () => {
  it('signs in once before the first call, even when three calls start together', async () => {
    const { supabase, signInAnonymously, rpc } = fakeSupabase();
    const signIn = deferred<{ error: null }>();
    signInAnonymously.mockReturnValue(signIn.promise);
    const client = createRpcClient(supabase);

    const calls = Promise.all([client.rpc('a'), client.rpc('b'), client.rpc('c')]);
    await vi.waitFor(() => expect(signInAnonymously).toHaveBeenCalled());
    expect(rpc).not.toHaveBeenCalled();
    signIn.resolve({ error: null });
    await calls;
    await client.rpc('d');

    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledTimes(4);
  });

  it('uses the stored session without signing in again', async () => {
    const { supabase, getSession, signInAnonymously } = fakeSupabase();
    getSession.mockResolvedValue({ data: { session: { access_token: 't' } } });

    await createRpcClient(supabase).rpc('ping');

    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it('does not replace a stored session that could not be refreshed with a new guest', async () => {
    const { supabase, getSession, signInAnonymously, rpc } = fakeSupabase();
    getSession.mockResolvedValueOnce({
      data: { session: null },
      error: { message: 'Failed to fetch' },
    });
    const client = createRpcClient(supabase);

    await expectGameError(client.rpc('ping'), 'server_unavailable');

    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a failed sign-in rejects with server_unavailable and is tried again on the next call', async () => {
    const { supabase, signInAnonymously, rpc } = fakeSupabase();
    signInAnonymously
      .mockResolvedValueOnce({ error: { message: 'Anonymous sign-ins are disabled' } })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const client = createRpcClient(supabase);

    await expectGameError(client.rpc('ping'), 'server_unavailable');
    await expectGameError(client.rpc('ping'), 'server_unavailable');
    expect(rpc).not.toHaveBeenCalled();

    await expect(client.rpc('ping')).resolves.toBe(true);
    expect(signInAnonymously).toHaveBeenCalledTimes(3);
  });

  it('passes the function name and its arguments on', async () => {
    const { supabase, rpc } = fakeSupabase();

    await createRpcClient(supabase).rpc('get_game', { p_game_id: 'g' });

    expect(rpc).toHaveBeenCalledWith('get_game', { p_game_id: 'g' });
  });

  it.each(['unknown_game', 'already_played', 'nickname_taken'] as const)(
    'an error with message %s becomes that GameError',
    async (code) => {
      const { supabase, rpc } = fakeSupabase();
      rpc.mockResolvedValue({ data: null, error: { message: code, code: 'P0001' } });

      await expectGameError(createRpcClient(supabase).rpc('get_game'), code);
    },
  );

  it('a fetch that throws, and an error with an unknown message, become server_unavailable', async () => {
    const { supabase, rpc } = fakeSupabase();
    rpc
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } })
      .mockResolvedValueOnce({ data: null, error: { message: 'toString' } });
    const client = createRpcClient(supabase);

    await expectGameError(client.rpc('ping'), 'server_unavailable');
    await expectGameError(client.rpc('ping'), 'server_unavailable');
    await expectGameError(client.rpc('ping'), 'server_unavailable');
  });

  it('the result comes back in camelCase', async () => {
    const { supabase, rpc } = fakeSupabase();
    rpc.mockResolvedValue({ data: { game_id: 'g', map: { scale_m: 5 } }, error: null });

    await expect(createRpcClient(supabase).rpc('get_game')).resolves.toEqual({
      gameId: 'g',
      map: { scaleM: 5 },
    });
  });
});

describe('createSupabase', () => {
  it('makes one client, on first use, that keeps its session and reads none from the address', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 1, error: null });
    const getSession = vi.fn().mockResolvedValue({ data: { session: {} }, error: null });
    createClient.mockReturnValue({ auth: { getSession }, rpc });

    const supabase = createSupabase('https://example.test', 'key');
    expect(createClient).not.toHaveBeenCalled();
    await supabase.auth.getSession();
    await expect(supabase.rpc('ping', { a: 1 })).resolves.toEqual({ data: 1, error: null });

    expect(createClient.mock.calls).toEqual([
      [
        'https://example.test',
        'key',
        { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } },
      ],
    ]);
    expect(rpc).toHaveBeenCalledWith('ping', { a: 1 });
  });
});
