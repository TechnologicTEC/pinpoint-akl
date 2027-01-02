import { afterEach, describe, expect, it, vi } from 'vitest';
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

// What the server of Phase 4 can say besides.
const NEW_CODES = [
  'server_full',
  'unknown_player',
  'too_many_friends',
  'invalid_name',
  'invalid_place',
  'place_too_close',
  'map_full',
  'not_enough_places',
  'map_published',
] as const;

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

  it.each([
    'unknown_game',
    'already_played',
    'nickname_taken',
    'unknown_lobby',
    'round_over',
  ] as const)('an error with message %s becomes that GameError', async (code) => {
    const { supabase, rpc } = fakeSupabase();
    rpc.mockResolvedValue({ data: null, error: { message: code, code: 'P0001' } });

    await expectGameError(createRpcClient(supabase).rpc('get_game'), code);
  });

  it.each(NEW_CODES)('passes on the server’s %s', async (code) => {
    const { supabase, rpc } = fakeSupabase();
    rpc.mockResolvedValue({ data: null, error: { message: code, code: 'P0001' } });

    await expectGameError(createRpcClient(supabase).rpc('create_map'), code);
  });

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

  describe('with a server that never answers', () => {
    afterEach(() => void vi.useRealTimers());

    const never = new Promise<never>(() => {});

    /** Whether the call has failed by now, and how. */
    function watch(call: Promise<unknown>) {
      const seen: { code: string | null } = { code: null };
      call.catch((error: GameError) => (seen.code = error.code));
      return seen;
    }

    it.each(['getSession', 'signInAnonymously', 'rpc'] as const)(
      'gives up after 8 s: %s',
      async (silent) => {
        vi.useFakeTimers();
        const fake = fakeSupabase();
        fake[silent].mockReturnValue(never);
        const call = watch(createRpcClient(fake.supabase).rpc('list_maps'));

        await vi.advanceTimersByTimeAsync(7_999);
        expect(call.code).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(call.code).toBe('server_unavailable');
      },
    );

    it('allows an admin call a minute', async () => {
      vi.useFakeTimers();
      const { supabase, rpc } = fakeSupabase();
      rpc.mockReturnValue(never);
      const call = watch(createRpcClient(supabase).rpc('admin_save_checked'));

      await vi.advanceTimersByTimeAsync(59_999);
      expect(call.code).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(call.code).toBe('server_unavailable');
    });

    it('keeps a sign-in that is only slow, so that the next call makes no second guest', async () => {
      vi.useFakeTimers();
      const { supabase, signInAnonymously } = fakeSupabase();
      const signIn = deferred<{ error: null }>();
      signInAnonymously.mockReturnValue(signIn.promise);
      const client = createRpcClient(supabase);
      const call = watch(client.rpc('ping'));
      await vi.advanceTimersByTimeAsync(8_000);
      expect(call.code).toBe('server_unavailable');

      signIn.resolve({ error: null });

      await expect(client.rpc('ping')).resolves.toBe(true);
      expect(signInAnonymously).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the session is no longer good', () => {
    const DENIED = { message: 'permission denied for function get_daily', code: '42501' };

    it.each([
      ['permission denied', { data: null, error: DENIED, status: 401 }],
      ['a 401', { data: null, error: { message: 'JWT expired', code: 'PGRST303' }, status: 401 }],
    ])('signs in again on %s and repeats the call', async (_, refusal) => {
      const { supabase, signInAnonymously, rpc } = fakeSupabase();
      const client = createRpcClient(supabase);
      await client.rpc('ping');
      rpc.mockResolvedValueOnce(refusal);

      await expect(client.rpc('get_daily', { a: 1 })).resolves.toBe(true);

      expect(signInAnonymously).toHaveBeenCalledTimes(2);
      expect(rpc.mock.calls.slice(1)).toEqual([
        ['get_daily', { a: 1 }],
        ['get_daily', { a: 1 }],
      ]);
    });

    it('signs in once for calls refused together', async () => {
      const { supabase, signInAnonymously, rpc } = fakeSupabase();
      const client = createRpcClient(supabase);
      await client.rpc('ping');
      rpc
        .mockResolvedValueOnce({ data: null, error: DENIED })
        .mockResolvedValueOnce({ data: null, error: DENIED });

      await Promise.all([client.rpc('a'), client.rpc('b')]);

      expect(signInAnonymously).toHaveBeenCalledTimes(2);
    });

    it('says so when a new guest takes the rejected player’s place, once', async () => {
      const { supabase, rpc } = fakeSupabase();
      const onNewPlayer = vi.fn();
      const client = createRpcClient(supabase, { onNewPlayer });
      await client.rpc('ping');
      expect(onNewPlayer).not.toHaveBeenCalled(); // the first guest takes nobody’s place
      rpc
        .mockResolvedValueOnce({ data: null, error: DENIED })
        .mockResolvedValueOnce({ data: null, error: DENIED });

      await Promise.all([client.rpc('a'), client.rpc('b')]);
      await client.rpc('c');

      expect(onNewPlayer).toHaveBeenCalledOnce();
    });

    it('says so too when the new guest could only be signed in by a later call', async () => {
      const { supabase, signInAnonymously, rpc } = fakeSupabase();
      const onNewPlayer = vi.fn();
      const client = createRpcClient(supabase, { onNewPlayer });
      await client.rpc('ping');
      rpc.mockResolvedValueOnce({ data: null, error: DENIED });
      signInAnonymously.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await expectGameError(client.rpc('a'), 'server_unavailable');
      expect(onNewPlayer).not.toHaveBeenCalled();

      await client.rpc('b');

      expect(onNewPlayer).toHaveBeenCalledOnce();
    });

    it('says nothing when the player’s own session is good after all', async () => {
      const { supabase, getSession, rpc } = fakeSupabase();
      getSession.mockResolvedValue({ data: { session: {} } });
      const onNewPlayer = vi.fn();
      const client = createRpcClient(supabase, { onNewPlayer });
      rpc.mockResolvedValueOnce({ data: null, error: DENIED });

      await client.rpc('a');

      expect(onNewPlayer).not.toHaveBeenCalled();
    });

    it('repeats it only once', async () => {
      const { supabase, rpc } = fakeSupabase();
      rpc.mockResolvedValue({ data: null, error: DENIED });

      await expectGameError(createRpcClient(supabase).rpc('get_daily'), 'server_unavailable');

      expect(rpc).toHaveBeenCalledTimes(2);
    });
  });

  it('waits for what must come before it looks for a session, and signs in no guest', async () => {
    const { supabase, getSession, signInAnonymously, rpc } = fakeSupabase();
    const before = deferred<void>();
    const client = createRpcClient(supabase, { before: before.promise });
    const call = client.rpc('ping');
    await new Promise((resolve) => setTimeout(resolve));
    expect(getSession).not.toHaveBeenCalled();

    getSession.mockResolvedValue({ data: { session: {} } });
    before.resolve();
    await call;

    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledOnce();
  });

  it('goes on as usual when what came before it failed', async () => {
    const { supabase } = fakeSupabase();
    const client = createRpcClient(supabase, { before: Promise.reject(new Error('no')) });

    await expect(client.rpc('ping')).resolves.toBe(true);
  });

  it('says when the server has answered, and not when it has failed', async () => {
    const { supabase, rpc } = fakeSupabase();
    const onAnswer = vi.fn();
    const client = createRpcClient(supabase, { onAnswer });
    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expectGameError(client.rpc('ping'), 'server_unavailable');
    expect(onAnswer).not.toHaveBeenCalled();

    await client.rpc('ping');
    expect(onAnswer).toHaveBeenCalledTimes(1);

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'no_locations' } });
    await expectGameError(client.rpc('get_daily'), 'no_locations');
    expect(onAnswer).toHaveBeenCalledTimes(2);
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
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
            flowType: 'pkce',
          },
          global: { fetch: expect.any(Function) },
        },
      ],
    ]);
    expect(rpc).toHaveBeenCalledWith('ping', { a: 1 });
  });

  it('passes the trips to Google on to that client', async () => {
    const auth = {
      linkIdentity: vi.fn().mockResolvedValue({ error: null }),
      signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    };
    createClient.mockReturnValue({ auth });
    const supabase = createSupabase('https://example.test', 'key');
    const google = { provider: 'google', options: { redirectTo: 'https://a.test/' } } as const;

    await supabase.auth.linkIdentity(google);
    await supabase.auth.signInWithOAuth(google);
    await supabase.auth.exchangeCodeForSession('abc');
    await supabase.auth.signOut({ scope: 'local' });

    expect(auth.linkIdentity).toHaveBeenCalledWith(google);
    expect(auth.signInWithOAuth).toHaveBeenCalledWith(google);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('gives the lobby channels the same client as the calls', async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: 1, error: null }) };
    createClient.mockClear().mockReturnValue(client);
    const supabase = createSupabase('https://example.test', 'key');

    await supabase.rpc('ping');

    await expect(supabase.load()).resolves.toBe(client);
    expect(createClient).toHaveBeenCalledOnce();
  });

  it.each([
    ['https://example.test/auth/v1/token', 8_000],
    ['https://example.test/rest/v1/rpc/get_round', 8_000],
    ['https://example.test/rest/v1/rpc/admin_recheck', 60_000],
  ])('ends a request to %s that has no answer after %i ms', async (url, limitMs) => {
    const limits = vi.spyOn(AbortSignal, 'timeout');
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    vi.stubGlobal('fetch', send);
    createClient.mockClear().mockReturnValue({ rpc: vi.fn().mockResolvedValue({}) });
    await createSupabase('https://example.test', 'key').rpc('ping');
    const limited = createClient.mock.calls[0][2].global.fetch as typeof fetch;

    await limited(url, { method: 'POST' });

    expect(limits).toHaveBeenCalledWith(limitMs);
    expect(send).toHaveBeenCalledWith(url, {
      method: 'POST',
      signal: limits.mock.results[0].value,
    });
    vi.unstubAllGlobals();
    limits.mockRestore();
  });
});
