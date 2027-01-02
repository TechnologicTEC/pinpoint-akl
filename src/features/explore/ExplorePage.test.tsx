import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import suburbsUrl from '../../../data/geo/suburbs.geojson?url';
import type { ExplorerProgress, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeOnline } from '../../test/helpers';
import { ExplorePage } from './ExplorePage';
import type { SuburbFeature } from './suburbShapes';

const square = (west: number): [number, number][] => [
  [west, -37],
  [west + 0.1, -37],
  [west + 0.1, -36.9],
  [west, -36.9],
  [west, -37],
];
const suburb = (id: string, name: string, west: number): SuburbFeature => ({
  properties: { id, name, kind: 'suburb', aliases: [] },
  geometry: { type: 'Polygon', coordinates: [square(west)] },
});

const FEATURES = [
  suburb('pon', 'Ponsonby', 174.5),
  suburb('ora', 'Ōrākei', 174.6),
  suburb('eps', 'Epsom', 174.7),
  suburb('rak', 'Rakino Island', 174.8),
];

const PROGRESS: ExplorerProgress = {
  suburbs: [
    { suburbId: 'pon', bestScore: 4120 },
    { suburbId: 'ora', bestScore: 4800 },
  ],
  available: ['pon', 'ora', 'eps'],
};

const fetchFile = vi.fn<typeof fetch>();
const file = () => Promise.resolve(Response.json({ features: FEATURES }));

function renderPage({
  explorerProgress = () => Promise.resolve(PROGRESS),
  server = true,
}: { explorerProgress?: OnlineApi['explorerProgress']; server?: boolean } = {}) {
  const online = fakeOnline({
    getProfile: () => Promise.resolve({ nickname: 'Tūī' } as Profile),
    explorerProgress,
  });
  render(
    <OnlineProvider api={server ? online : null}>
      <MemoryRouter>
        <ExplorePage />
      </MemoryRouter>
    </OnlineProvider>,
  );
  return userEvent.setup();
}

const picture = () => screen.findByRole('img', { name: /a picture of the table/ });
const readout = () => screen.getByTestId('explore-suburb');
const scrollIntoView = vi.fn();

beforeEach(() => {
  fetchFile.mockReset().mockImplementation(file);
  vi.stubGlobal('fetch', fetchFile);
  scrollIntoView.mockReset();
  // jsdom has neither.
  Element.prototype.scrollIntoView = scrollIntoView;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup(); // a page still loading would look for the globals after they have gone
  vi.unstubAllGlobals();
});

describe('ExplorePage', () => {
  it('says it needs the server when there is none, and fetches nothing', () => {
    renderPage({ server: false });
    expect(screen.getByRole('heading', { level: 1, name: 'Explore' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('opens with the suburbs found and the count of each medal', async () => {
    renderPage();
    expect(await screen.findByText('2 of 3 suburbs found')).toBeInTheDocument();
    expect(screen.getByTestId('explore-gold')).toHaveTextContent(/^1$/);
    expect(screen.getByTestId('explore-silver')).toHaveTextContent(/^1$/);
    expect(screen.getByTestId('explore-bronze')).toHaveTextContent(/^0$/);
    await picture();
    expect(fetchFile).toHaveBeenCalledExactlyOnceWith(suburbsUrl, expect.anything());
  });

  it('has the numbers and the table’s heading while the map’s file loads', async () => {
    const response = deferred<Response>();
    fetchFile.mockReturnValue(response.promise);
    renderPage();

    expect(await screen.findByText('2 of 3 suburbs found')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Suburbs' })).toBeInTheDocument();
    expect(screen.getByText('Loading the map…')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    await act(async () => response.resolve(await file()));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it.each([
    ['cannot be fetched', () => Promise.reject(new TypeError('no network'))],
    ['is not there', () => Promise.resolve(new Response('', { status: 404 }))],
  ])('keeps the numbers and offers another go when the file %s', async (_, failure) => {
    fetchFile.mockImplementationOnce(failure);
    const user = renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The map didn’t load.');
    expect(screen.getByText('2 of 3 suburbs found')).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await picture()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the medals can’t be reached, as before the server has them, and tries again', async () => {
    const explorerProgress = vi
      .fn<OnlineApi['explorerProgress']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(PROGRESS);
    const user = renderPage({ explorerProgress });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your medals can’t be reached right now.');
    expect(fetchFile).not.toHaveBeenCalled();

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('2 of 3 suburbs found')).toBeInTheDocument();
  });

  it('shows a suburb that is pointed at, and the chosen one again after', async () => {
    const user = renderPage();
    const shape = (id: string) => screen.getByRole('img').querySelector(`[data-suburb="${id}"]`)!;
    const pointAt = (id: string, clientX: number) =>
      user.pointer({ target: shape(id), coords: { clientX, clientY: 50 } });
    await picture();
    expect(readout()).toHaveTextContent('Choose a suburb to see your best score there.');

    await user.click(shape('ora'));
    expect(readout()).toHaveTextContent('Ōrākei: best 4,800, gold.');
    await pointAt('pon', 20);
    expect(readout()).toHaveTextContent('Ponsonby: best 4,120, silver. Gold needs 4,750.');
    await pointAt('rak', 80);
    expect(readout()).toHaveTextContent('Rakino Island can’t be played yet.');
    await user.unhover(shape('rak'));
    expect(readout()).toHaveTextContent('Ōrākei: best 4,800, gold.');
  });

  it('shows a suburb chosen in the table, and brings it up on the map', async () => {
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Epsom' }));

    expect(readout()).toHaveTextContent('Epsom: no score yet. Bronze needs 2,500.');
    expect(readout()).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: 'Epsom' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Epsom' })).toHaveFocus();
    expect((await picture()).getAttribute('viewBox')).toMatch(/ 250 237\.5$/); // four times closer
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
  });

  it('has a key that says in words what the colours mean', async () => {
    renderPage();
    const key = within(await screen.findByRole('list', { name: 'Key to the map' }));
    expect(key.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'GGold',
      'SSilver',
      'BBronze',
      'No medal yet',
      'Dimmer: can’t be played yet',
    ]);
  });

  it('says how medals work', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'How medals work' });
    const text = document.body.textContent;
    expect(text).toContain('bronze from 2,500, silver from 4,000 and gold from 4,750');
    expect(text).toContain('Rounds on official maps count, whether you play solo or with others.');
    expect(text).toContain('Suburb Streak and community maps don’t.');
  });

  it('names a medal’s suburb that can no longer be played', async () => {
    renderPage({
      explorerProgress: () =>
        Promise.resolve({
          ...PROGRESS,
          suburbs: [...PROGRESS.suburbs, { suburbId: 'rak', bestScore: 2600 }],
        }),
    });
    expect(
      await screen.findByText(
        'Your medals still count in suburbs that can’t be played right now: Rakino Island (bronze).',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('3 of 3 suburbs found')).toBeInTheDocument();
    expect(screen.getByTestId('explore-bronze')).toHaveTextContent(/^1$/);
  });

  it('says so while no suburb can be played', async () => {
    renderPage({ explorerProgress: () => Promise.resolve({ suburbs: [], available: [] }) });
    await picture();
    expect(screen.getAllByText('No suburb can be played yet.')).toHaveLength(2); // over the list too
    expect(screen.queryByText(/suburbs found/)).not.toBeInTheDocument();
  });
});
