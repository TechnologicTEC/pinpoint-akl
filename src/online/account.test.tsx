import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../test/helpers';
import { AccountProvider, useAccount } from './account';
import { AccountError, createAccountApi } from './accountApi';
import type { GoogleAuth } from './client';
import type { GoogleReturn } from './googleReturn';

const NOW = Date.parse('2027-01-03T00:00:00Z');
const HOUR = 3_600_000;

type Auth = GoogleAuth['auth'];

/** The account of a page opened with `returned` in its address, where everything asked for works. */
function setUp({
  returned = null,
  note,
}: { returned?: GoogleReturn; note?: { intent: string; at: number } | string } = {}) {
  if (note) {
    localStorage.setItem('pinpoint.google', typeof note === 'string' ? note : JSON.stringify(note));
  }
  const auth = {
    linkIdentity: vi.fn<Auth['linkIdentity']>().mockResolvedValue({ error: null }),
    signInWithOAuth: vi.fn<Auth['signInWithOAuth']>().mockResolvedValue({ error: null }),
    exchangeCodeForSession: vi
      .fn<Auth['exchangeCodeForSession']>()
      .mockResolvedValue({ error: null }),
    signOut: vi.fn<Auth['signOut']>().mockResolvedValue({ error: null }),
  };
  const reload = vi.fn();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const account = createAccountApi({
    auth,
    url: 'https://example.test',
    publishableKey: 'key',
    storage: localStorage,
    // As the browser has it while the player is looking at a page with a query and a hash.
    location: Object.assign(new URL('https://technologictec.github.io/pinpoint-akl/?a=b#/profile'), {
      reload,
    }),
    returned,
    fetch,
    now: () => NOW,
  });
  return { account, auth, reload, fetch };
}

const noted = () => JSON.parse(localStorage.getItem('pinpoint.google') ?? 'null') as unknown;
const settings = (google: unknown) => new Response(JSON.stringify({ external: { google } }));

beforeEach(() => localStorage.clear());
afterEach(() => void vi.restoreAllMocks());

describe('leaving for Google', () => {
  it.each([
    ['keepProgress', 'linkIdentity', 'link'],
    ['switchAccount', 'signInWithOAuth', 'switch'],
  ] as const)(
    'asks for the page’s own address without query or hash as the way back: %s',
    async (method, call, intent) => {
      const { account, auth } = setUp();
      auth[call].mockImplementation(async () => {
        expect(noted()).toEqual({ intent, at: NOW }); // before the page is left
        return { error: null };
      });

      await account[method]();

      expect(auth[call].mock.calls).toEqual([
        [
          {
            provider: 'google',
            options: { redirectTo: 'https://technologictec.github.io/pinpoint-akl/' },
          },
        ],
      ]);
      expect.assertions(2);
    },
  );

  it.each([
    ['manual linking is off', { code: 'manual_linking_disabled', message: '' }, 'not_set_up'],
    ['anything else is wrong', { code: 'validation_failed', message: '' }, 'failed'],
  ] as const)('says why it could not when %s, and keeps no note', async (_, error, outcome) => {
    const { account, auth } = setUp();
    auth.linkIdentity.mockResolvedValue({ error });

    const reason = await account.keepProgress().catch((caught: unknown) => caught);

    expect(reason).toBeInstanceOf(AccountError);
    expect(reason).toMatchObject({ outcome });
    expect(noted()).toBeNull();
  });

  it('says it failed when the call is thrown out', async () => {
    const { account, auth } = setUp();
    auth.signInWithOAuth.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(account.switchAccount()).rejects.toMatchObject({ outcome: 'failed' });

    expect(noted()).toBeNull();
  });
});

describe('coming back from Google', () => {
  it.each([
    ['link', 'linked'],
    ['switch', 'switched'],
  ])('exchanges the code after leaving to %s: %s, told once', async (intent, outcome) => {
    const { account, auth } = setUp({ returned: { code: 'abc' }, note: { intent, at: NOW - 60_000 } });

    await expect(account.takeOutcome()).resolves.toBe(outcome);
    await expect(account.takeOutcome()).resolves.toBeNull();

    expect(auth.exchangeCodeForSession.mock.calls).toEqual([['abc']]);
    expect(noted()).toBeNull();
  });

  it('is not settled until the exchange is', async () => {
    const exchange = deferred<{ error: null }>();
    const settled = vi.fn();
    const { account, auth } = setUp();
    auth.exchangeCodeForSession.mockReturnValue(exchange.promise);
    await account.keepProgress();
    const back = createAccountApi({
      auth,
      url: '',
      publishableKey: '',
      storage: localStorage,
      location: Object.assign(new URL('https://example.test'), { reload: vi.fn() }),
      returned: { code: 'abc' },
      now: () => NOW,
    });
    void back.back.then(settled);

    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    exchange.resolve({ error: null });

    await expect(back.back).resolves.toBe('linked');
  });

  it.each([
    ['no note', undefined],
    ['a note over an hour old', { intent: 'link', at: NOW - HOUR - 1 }],
    ['a note from the future', { intent: 'link', at: NOW + HOUR }],
    ['a note that makes no sense', 'x'],
    ['a note of something else', '{"intent":"other"}'],
  ])('throws a code with %s away', async (_, note) => {
    const { account, auth } = setUp({ returned: { code: 'abc' }, note });

    await expect(account.takeOutcome()).resolves.toBeNull();

    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(noted()).toBeNull();
  });

  it.each([
    ['identity_already_exists', 'taken'],
    ['access_denied', 'cancelled'],
    ['server_error', 'failed'],
  ])('takes %s as %s', async (error, outcome) => {
    const { account, auth } = setUp({ returned: { error }, note: { intent: 'link', at: NOW } });

    await expect(account.takeOutcome()).resolves.toBe(outcome);

    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(noted()).toBeNull();
  });

  it.each([
    ['refused', () => Promise.resolve({ error: { message: 'no' } }), 'failed'],
    ['thrown out', () => Promise.reject(new TypeError('Failed to fetch')), 'failed'],
    [
      'refused for a Google account already in use',
      () => Promise.resolve({ error: { message: '', code: 'identity_already_exists' } }),
      'taken',
    ],
  ])('an exchange that is %s leaves the session alone', async (_, answer, outcome) => {
    const { account, auth } = setUp();
    auth.exchangeCodeForSession.mockImplementation(answer);
    await account.keepProgress();
    const { takeOutcome } = createAccountApi({
      auth,
      url: '',
      publishableKey: '',
      storage: localStorage,
      location: Object.assign(new URL('https://example.test'), { reload: vi.fn() }),
      returned: { code: 'abc' },
      now: () => NOW,
    });

    await expect(takeOutcome()).resolves.toBe(outcome);

    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('has nothing to tell when the page is opened in the ordinary way', async () => {
    const { account } = setUp();
    await expect(account.takeOutcome()).resolves.toBeNull();
  });
});

describe('googleReady', () => {
  it('reads it in the server’s settings', async () => {
    const { account, fetch } = setUp();
    fetch.mockResolvedValue(settings(true));

    await expect(account.googleReady()).resolves.toBe(true);

    expect(fetch).toHaveBeenCalledWith('https://example.test/auth/v1/settings', {
      headers: { apikey: 'key' },
      signal: expect.any(AbortSignal),
    });
  });

  it.each<[string, () => Promise<Response>]>([
    ['cannot be fetched', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['are refused', () => Promise.resolve(new Response('{"external":{"google":true}}', { status: 401 }))],
    ['are not JSON', () => Promise.resolve(new Response('<html>'))],
    ['are empty', () => Promise.resolve(new Response('{}'))],
    ['say no', () => Promise.resolve(settings(false))],
  ])('is false when the settings %s, and is asked once', async (_, answer) => {
    const { account, fetch } = setUp();
    fetch.mockImplementation(answer);

    await expect(account.googleReady()).resolves.toBe(false);
    await expect(account.googleReady()).resolves.toBe(false);

    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('signOut', () => {
  it('signs out of this browser only, then loads the page again', async () => {
    const { account, auth, reload } = setUp();
    auth.signOut.mockImplementation(async () => {
      expect(reload).not.toHaveBeenCalled();
      return { error: null };
    });

    await account.signOut();

    expect(auth.signOut.mock.calls).toEqual([[{ scope: 'local' }]]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('loads it again when only the server was not told, as the session is gone by then', async () => {
    const { account, auth, reload } = setUp();
    auth.signOut.mockResolvedValue({ error: { message: 'Failed to fetch' } });

    await account.signOut();

    expect(reload).toHaveBeenCalledOnce();
  });

  it('fails, and loads nothing, when it could not be tried', async () => {
    const { account, auth, reload } = setUp();
    auth.signOut.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(account.signOut()).rejects.toMatchObject({ outcome: 'failed' });

    expect(reload).not.toHaveBeenCalled();
  });
});

describe('useAccount', () => {
  it('gives the account, or null when no server is configured', () => {
    const { account } = setUp();
    const { result } = renderHook(useAccount, {
      wrapper: ({ children }) => <AccountProvider api={account}>{children}</AccountProvider>,
    });
    expect(result.current).toBe(account);

    expect(renderHook(useAccount).result.current).toBeNull();
  });
});
