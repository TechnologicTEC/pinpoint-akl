import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { OFFICIAL_MAPS } from '../../data/maps';
import type { OnlineApi, PoolStatus, Profile } from '../../lib/onlineTypes';
import { GameError, PanoError, type LatLng } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeOnline } from '../../test/helpers';
import { PoolPage } from './PoolPage';

const verify = vi.hoisted(() => vi.fn<(point: LatLng) => Promise<string | null>>());
vi.mock('../../pano', () => ({ createVerifier: async () => verify }));

const config = vi.hoisted(() => ({ mapsProvider: 'mock', supabaseUrl: '' }));
vi.mock('../../app/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/config')>()),
  config,
}));

const player = { nickname: 'Tūī', isAdmin: false } as Profile;
const owner = { ...player, isAdmin: true };

const features = Array.from({ length: 284 }, (_, index) => ({ properties: { id: index } }));
// In the city centre, which is also on the All Auckland and Central Isthmus maps.
const points = Array.from({ length: 60 }, (_, index) => [-36.86 + index * 0.0001, 174.76]);

const statusOf = (overrides: Partial<PoolStatus> = {}): PoolStatus => ({
  suburbs: 284,
  checked: [],
  verifiedByMap: Object.fromEntries(OFFICIAL_MAPS.map(({ slug }) => [slug, 0])),
  stale: [],
  ...overrides,
});

function renderPage(overrides: Partial<OnlineApi> = {}, profile = owner) {
  const api = fakeOnline({
    getProfile: () => Promise.resolve(profile),
    adminStatus: () => Promise.resolve(statusOf()),
    adminSaveChecked: (rows) => Promise.resolve(rows.length),
    ...overrides,
  });
  render(
    <MemoryRouter>
      <OnlineProvider api={api}>
        <PoolPage />
      </OnlineProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const startButton = () => screen.findByTestId('pool-start');

const fetched = vi.fn<(url: string | URL) => Promise<Response>>();

beforeEach(() => {
  Object.assign(config, { mapsProvider: 'mock', supabaseUrl: 'http://127.0.0.1:54321' });
  verify.mockReset().mockResolvedValue('pano');
  fetched
    .mockReset()
    .mockImplementation(async (url) =>
      Response.json(String(url).includes('suburbs') ? { features } : { points }),
    );
  vi.stubGlobal('fetch', fetched);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PoolPage', () => {
  test('needs the server', async () => {
    renderPage({ getProfile: () => Promise.reject(new GameError('server_unavailable')) });
    expect(await screen.findByTestId('online-required')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Location pool');
  });

  test('a non-admin sees the code form; a right code shows the pool; a wrong one shows the message', async () => {
    const claimAdmin = vi
      .fn<OnlineApi['claimAdmin']>()
      .mockRejectedValueOnce(new GameError('not_allowed'))
      .mockResolvedValue();
    const user = renderPage({ claimAdmin }, player);

    const field = await screen.findByTestId('admin-code');
    expect(field).toHaveAccessibleName('Owner’s code');
    expect(screen.queryByTestId('pool-start')).not.toBeInTheDocument();
    expect(fetched).not.toHaveBeenCalled();

    await user.type(field, 'wrong-code');
    await user.click(screen.getByRole('button', { name: 'Claim' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That code isn’t right, or it has been used.',
    );

    await user.clear(field);
    await user.type(field, ' right-code {Enter}');

    expect(await startButton()).toBeInTheDocument();
    expect(claimAdmin.mock.calls).toEqual([['wrong-code'], ['right-code']]);
    expect(screen.queryByTestId('admin-code')).not.toBeInTheDocument();
  });

  test('a claim that does not reach the server does not blame the code', async () => {
    const user = renderPage(
      { claimAdmin: () => Promise.reject(new GameError('server_unavailable')) },
      player,
    );
    await user.type(await screen.findByTestId('admin-code'), 'right-code');
    await user.click(screen.getByRole('button', { name: 'Claim' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/game server isn’t answering/);
  });

  test('Load suburbs posts 284 features in batches of 40', async () => {
    const adminLoadSuburbs = vi.fn<OnlineApi['adminLoadSuburbs']>(async (sent) => sent.length);
    const user = renderPage({
      adminStatus: () => Promise.resolve(statusOf({ suburbs: 0 })),
      adminLoadSuburbs,
    });

    expect(await startButton()).toBeDisabled();
    expect(await startButton()).toHaveAccessibleDescription(/Load the suburbs first/);
    expect(screen.getByTestId('pool-suburbs')).toHaveTextContent('0 of 284');
    expect(fetched.mock.calls.some(([url]) => String(url).includes('suburbs'))).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Load suburbs' }));

    await waitFor(() => expect(screen.getByTestId('pool-suburbs')).toHaveTextContent('284 of 284'));
    expect(adminLoadSuburbs.mock.calls.map(([sent]) => sent.length)).toEqual([
      40, 40, 40, 40, 40, 40, 40, 4,
    ]);
    expect(adminLoadSuburbs.mock.calls.flatMap(([sent]) => sent)).toEqual(features);
    expect(screen.queryByRole('button', { name: 'Load suburbs' })).not.toBeInTheDocument();
    expect(await startButton()).toBeEnabled();
  });

  test('a copy of the site without a Google key cannot fill a real server with made-up places', async () => {
    config.supabaseUrl = 'https://abcdefgh.supabase.co';
    renderPage();

    expect(await startButton()).toBeDisabled();
    expect(await startButton()).toHaveAccessibleDescription(/no Google key/);
  });

  test('a copy of the site with a Google key can fill a real server', async () => {
    Object.assign(config, { mapsProvider: 'google', supabaseUrl: 'https://abcdefgh.supabase.co' });
    renderPage();

    expect(await startButton()).toBeEnabled();
  });

  test('a failed load of the suburbs says so and can be tried again', async () => {
    const adminLoadSuburbs = vi
      .fn<OnlineApi['adminLoadSuburbs']>()
      .mockResolvedValueOnce(40)
      .mockRejectedValueOnce(new GameError('server_unavailable'));
    const user = renderPage({
      adminStatus: () => Promise.resolve(statusOf({ suburbs: 0 })),
      adminLoadSuburbs,
    });
    await user.click(await screen.findByRole('button', { name: 'Load suburbs' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/game server isn’t answering/);
    expect(screen.getByTestId('pool-suburbs')).toHaveTextContent('40 of 284');
    expect(screen.getByRole('button', { name: 'Load suburbs' })).toBeEnabled();
    expect(await startButton()).toBeDisabled();
  });

  test('says what a run needs before it starts, and how much there is to do', async () => {
    renderPage({
      adminStatus: () =>
        Promise.resolve(statusOf({ checked: [1, 2], stale: [{ id: 9, lat: -36.85, lng: 174.76 }] })),
    });
    await startButton();

    expect(screen.getByText(/keep this tab open/i)).toHaveTextContent(/Google doesn’t charge/);
    expect(screen.getByTestId('pool-checked')).toHaveTextContent('2 of 60');
    expect(screen.getByTestId('pool-stale')).toHaveTextContent('1');
    expect(within(screen.getByRole('table')).getAllByRole('rowheader')).toHaveLength(9);
  });

  test('the counts update as batches are saved and a map shows "online" at 150', async () => {
    const counts = { auckland: 400, 'city-centre': 101, central: 100 };
    const secondSave = deferred<number>();
    const adminSaveChecked = vi
      .fn<OnlineApi['adminSaveChecked']>()
      .mockResolvedValueOnce(50)
      .mockReturnValueOnce(secondSave.promise);
    // One of the first fifty has no panorama.
    verify.mockImplementation(async ({ lat }) => (lat === points[0][0] ? null : 'pano'));
    const user = renderPage({
      adminStatus: () => Promise.resolve(statusOf({ verifiedByMap: counts })),
      adminSaveChecked,
    });
    const cityCentre = await screen.findByTestId('pool-map-city-centre');
    const central = screen.getByTestId('pool-map-central');
    expect(cityCentre).toHaveTextContent(/101.*needs 49 more/);
    expect(
      screen.getByText('A map goes online once it has 150 places with Street View.'),
    ).toBeInTheDocument();

    await user.click(await startButton());

    await waitFor(() => expect(screen.getByTestId('pool-checked')).toHaveTextContent('50 of 60'));
    expect(cityCentre).toHaveTextContent(/150.*online/);
    expect(central).toHaveTextContent(/149.*needs 1 more/);
    expect(screen.getByTestId('pool-map-auckland')).toHaveTextContent('449');
    expect(screen.getByTestId('pool-map-waiheke')).toHaveTextContent(/0.*needs 150 more/);

    await act(async () => secondSave.resolve(10));

    expect(screen.getByTestId('pool-checked')).toHaveTextContent('60 of 60');
    expect(central).toHaveTextContent(/159.*online/);
    expect(await startButton()).toHaveTextContent('Start');
  });

  test('Start becomes Pause, and comes back once the lookups under way are saved', async () => {
    const answer = deferred<string | null>();
    verify.mockReturnValue(answer.promise);
    const user = renderPage();

    await user.click(await startButton());
    expect(await startButton()).toHaveTextContent('Pause');
    await user.click(await startButton());
    expect(await startButton()).toHaveAttribute('aria-busy', 'true');

    await act(async () => answer.resolve('pano'));

    expect(await startButton()).toHaveTextContent('Start');
    expect(screen.getByText(/^Paused/)).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('pool-checked')).toHaveTextContent('4 of 60');
  });

  test('provider_down stops the run, shows "Street View isn’t answering. Try again later.", and saves nothing unverified as rejected', async () => {
    const adminSaveChecked = vi.fn<OnlineApi['adminSaveChecked']>();
    verify.mockRejectedValue(new PanoError('provider_down'));
    const user = renderPage({ adminSaveChecked });

    await user.click(await startButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Street View isn’t answering. Try again later.',
    );
    expect(adminSaveChecked).not.toHaveBeenCalled();
    expect(await startButton()).toHaveTextContent('Start');
    expect(await startButton()).toBeEnabled();
  });

  test('a pool that does not load can be asked for again', async () => {
    const adminStatus = vi
      .fn<OnlineApi['adminStatus']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(statusOf());
    const user = renderPage({ adminStatus });

    expect(await screen.findByRole('alert')).toHaveTextContent('The pool didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await startButton()).toBeInTheDocument();
  });
});
