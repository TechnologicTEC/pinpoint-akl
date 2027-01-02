import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { PartyProvider } from '../../party/context';
import { deferred, fakeOnline, fakeParty } from '../../test/helpers';
import { MapsPage } from './MapsPage';
import { communityMap, draftMap, PLAYER } from './testMaps';

type Page = Awaited<ReturnType<OnlineApi['browseMaps']>>;

const page = (names: string[], rest: Partial<Page> = {}): Page => ({
  maps: names.map((name) => communityMap({ slug: name.toLowerCase(), name })),
  page: 1,
  hasMore: false,
  ...rest,
});

function renderMaps(overrides: Partial<OnlineApi> | null = {}, address = '/maps') {
  const browseMaps = vi.fn<OnlineApi['browseMaps']>().mockResolvedValue(page(['Alpha', 'Beta']));
  const online =
    overrides && fakeOnline({ getProfile: async () => PLAYER, browseMaps, ...overrides });
  const router = createMemoryRouter([{ path: '/maps', element: <MapsPage /> }], {
    initialEntries: [address],
  });
  render(
    <OnlineProvider api={online}>
      <PartyProvider api={fakeParty()}>
        <RouterProvider router={router} />
      </PartyProvider>
    </OnlineProvider>,
  );
  return { browseMaps, router, user: userEvent.setup() };
}

const names = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

describe('MapsPage', () => {
  it('says what games on these maps leave out', () => {
    renderMaps(null);
    expect(
      screen.getByText(/earn XP, but no medals, score badges or leaderboard place/),
    ).toBeInTheDocument();
  });

  it('needs the server', () => {
    renderMaps(null);
    expect(screen.getByRole('heading', { level: 1, name: 'Maps' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });

  it('opens on the most played maps, with a way to make one', async () => {
    const { browseMaps } = renderMaps();

    expect(await screen.findAllByTestId('map-card')).toHaveLength(2);
    expect(browseMaps).toHaveBeenCalledExactlyOnceWith('plays', 1);
    expect(screen.getByRole('button', { name: 'Most played' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('map-new')).toHaveAccessibleName('Make a map');
    expect(screen.getByTestId('map-new')).toHaveAttribute('href', '/maps/new');
  });

  it.each([
    ['Most liked', 'likes'],
    ['Newest', 'new'],
  ] as const)('sorts by %s, and keeps it in the address', async (label, sort) => {
    const { browseMaps, router, user } = renderMaps();
    await screen.findAllByTestId('map-card');

    await user.click(screen.getByRole('button', { name: label }));

    expect(browseMaps).toHaveBeenLastCalledWith(sort, 1);
    expect(router.state.location.search).toBe(`?sort=${sort}`);
    await screen.findAllByTestId('map-card');
  });

  it('opens on the list in the address', async () => {
    const { browseMaps } = renderMaps({}, '/maps?sort=new');
    await screen.findAllByTestId('map-card');
    expect(browseMaps).toHaveBeenCalledExactlyOnceWith('new', 1);
  });

  it('shows the player’s own maps, drafts too, under Yours', async () => {
    const mine = [draftMap({ slug: 'd1', name: 'Half done' }), communityMap({ isMine: true })];
    const { browseMaps } = renderMaps({ myMaps: async () => mine }, '/maps?sort=mine');

    await screen.findAllByTestId('map-card');
    expect(names()).toEqual(['Half done', 'Volcano loop']);
    expect(screen.getByRole('link', { name: 'Edit Half done' })).toHaveAttribute(
      'href',
      '/maps/d1/edit',
    );
    expect(browseMaps).not.toHaveBeenCalled();
  });

  it('adds the next page below, each map once, and then has no more to show', async () => {
    const next = deferred<Page>();
    const browseMaps = vi
      .fn<OnlineApi['browseMaps']>()
      .mockResolvedValueOnce(page(['Alpha', 'Beta'], { hasMore: true }))
      .mockReturnValueOnce(next.promise);
    const { user } = renderMaps({ browseMaps });

    await user.dblClick(await screen.findByRole('button', { name: 'Show more' }));
    expect(browseMaps).toHaveBeenCalledTimes(2);
    expect(browseMaps).toHaveBeenLastCalledWith('plays', 2);

    // A map that somebody has just played may have moved down a page.
    await act(async () => next.resolve(page(['Beta', 'Gamma'], { page: 2 })));
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
    // The button that had the focus has gone: it carries on at the first new map.
    expect(screen.getAllByTestId('map-card')[2]).toHaveFocus();
  });

  it('keeps what it has when the next page doesn’t load, and asks for it again', async () => {
    const browseMaps = vi
      .fn<OnlineApi['browseMaps']>()
      .mockResolvedValueOnce(page(['Alpha'], { hasMore: true }))
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValueOnce(page(['Beta'], { page: 2 }));
    const { user } = renderMaps({ browseMaps });

    await user.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The maps didn’t load.');
    expect(names()).toEqual(['Alpha']);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(names()).toEqual(['Alpha', 'Beta']));
  });

  it('says when the maps don’t load, and puts the focus on the heading for a retry', async () => {
    const browseMaps = vi
      .fn<OnlineApi['browseMaps']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(page(['Alpha']));
    const { user } = renderMaps({ browseMaps });

    expect(await screen.findByRole('alert')).toHaveTextContent('The maps didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('map-card')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it.each([
    ['/maps', 'No maps here yet.'],
    ['/maps?sort=mine', 'You haven’t made a map yet.'],
  ])('says when the list at %s is empty, and offers to make a map', async (address, text) => {
    const none: CommunityMap[] = [];
    renderMaps({ browseMaps: async () => page([]), myMaps: async () => none }, address);

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Make a map' })).toHaveLength(2);
  });
});
