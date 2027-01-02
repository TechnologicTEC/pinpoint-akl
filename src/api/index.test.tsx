import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '../app/AppLayout';
import { OnlineProvider } from '../online/OnlineProvider';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

const DENIED = { data: null, error: { message: 'permission denied', code: '42501' } };

/**
 * A server where each guest, and the player behind the Google code 'good', has a nickname. `log`
 * lists what it was asked, in order.
 */
function fakeServer({ signedIn = null }: { signedIn?: string | null } = {}) {
  const log: string[] = [];
  const server = { player: signedIn, guests: 0, log };
  createClient.mockReturnValue({
    auth: {
      getSession: async () => ({ data: { session: server.player && {} }, error: null }),
      signInAnonymously: async () => {
        log.push('guest');
        server.player = `Guest ${++server.guests}`;
        return { error: null };
      },
      exchangeCodeForSession: async (code: string) => {
        log.push(`exchange ${code}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (code !== 'good') return { error: { message: 'invalid flow state' } };
        server.player = 'Kererū';
        return { error: null };
      },
    },
    rpc: async (fn: string) => {
      log.push(fn);
      if (!server.player) return DENIED;
      return { data: { nickname: server.player }, error: null };
    },
  });
  return server;
}

/** Loads the module as a page opened at this address does. */
async function open(address: string, note?: 'link' | 'switch') {
  if (note) {
    localStorage.setItem('pinpoint.google', JSON.stringify({ intent: note, at: Date.now() }));
  }
  window.history.replaceState(null, '', address);
  vi.resetModules();
  return import('./index');
}

const address = () => window.location.pathname + window.location.search + window.location.hash;

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_BACKEND', 'supabase');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.test');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'key');
});
afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, '', '/');
});

describe('a page that Google sent the player back to', () => {
  it('exchanges the code before the first call, and signs in no guest', async () => {
    const { log } = fakeServer();
    const { online, account } = await open('/pinpoint-akl/?code=good', 'link');
    expect(address()).toBe('/pinpoint-akl/#/profile');

    await expect(online!.getProfile()).resolves.toEqual({ nickname: 'Kererū' });

    expect(log).toEqual(['exchange good', 'get_profile']);
    await expect(account!.takeOutcome()).resolves.toBe('linked');
  });

  it('a code without a note is dropped and the address still cleaned', async () => {
    const { log } = fakeServer({ signedIn: 'Tūī' });
    const { online, account } = await open('/pinpoint-akl/?code=good');
    expect(address()).toBe('/pinpoint-akl/#/profile');

    await expect(online!.getProfile()).resolves.toEqual({ nickname: 'Tūī' });

    expect(log).toEqual(['get_profile']);
    await expect(account!.takeOutcome()).resolves.toBeNull();
  });

  it('after a failed exchange the guest’s session and calls go on as before', async () => {
    const { log } = fakeServer({ signedIn: 'Tūī' });
    const { online, account } = await open('/?code=bad', 'link');

    await expect(online!.getProfile()).resolves.toEqual({ nickname: 'Tūī' });

    expect(log).toEqual(['exchange bad', 'get_profile']);
    await expect(account!.takeOutcome()).resolves.toBe('failed');
  });

  it('leaves the address of an ordinary visit alone', async () => {
    fakeServer();
    await open('/?map=abcd2345#/play');
    expect(address()).toBe('/?map=abcd2345#/play');
  });
});

it('a new guest in place of a rejected session refreshes the nickname in the header', async () => {
  const server = fakeServer({ signedIn: 'Tūī' });
  const { online, watchNewPlayer } = await open('/');
  render(
    <OnlineProvider api={online} watchNewPlayer={watchNewPlayer}>
      <MemoryRouter>
        <AppLayout />
      </MemoryRouter>
    </OnlineProvider>,
  );
  expect(await screen.findByText('Tūī')).toBeInTheDocument();

  server.player = null; // as when the server has deleted the guest
  await online!.getDaily();

  expect(await screen.findByText('Guest 1')).toBeInTheDocument();
  expect(screen.queryByText('Tūī')).not.toBeInTheDocument();
});
