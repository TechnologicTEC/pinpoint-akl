import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMap } from '../../data/maps';
import type { CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import { GameError, PanoError, type MapPlace, type PanoViewProps } from '../../lib/types';
import { fractionToLatLng } from '../../map/project';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeOnline } from '../../test/helpers';
import { EditMapPage } from './EditMapPage';
import { mapLink } from './mapText';
import { communityMap, draftMap, mapPlace, mapPlaces, PLAYER } from './testMaps';

const street = vi.hoisted(() => ({
  verify: vi.fn<(at: { lat: number; lng: number }) => Promise<string | null>>(),
  made: 0,
  props: null as PanoViewProps | null,
}));

vi.mock('../../pano', async () => {
  const { useEffect } = await import('react');
  return {
    createVerifier: async () => street.verify,
    PanoView: (props: PanoViewProps) => {
      useEffect(() => {
        street.made += 1;
      }, []);
      useEffect(() => {
        street.props = props;
      });
      return <div data-testid="pano" data-target={JSON.stringify(props.target)} />;
    },
  };
});

const config = vi.hoisted(() => ({ mapsProvider: 'mock', supabaseUrl: '' }));
vi.mock('../../app/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/config')>()),
  config,
}));

beforeEach(() => {
  Object.assign(config, { mapsProvider: 'mock', supabaseUrl: 'http://127.0.0.1:54321' });
  street.verify.mockReset().mockResolvedValue('pano-1');
  street.made = 0;
  street.props = null;
});

const AUCKLAND = getMap('auckland')!.bounds;

async function open(
  {
    map = draftMap(),
    places = [] as MapPlace[],
  }: { map?: CommunityMap; places?: MapPlace[] } = {},
  overrides: Partial<OnlineApi> = {},
) {
  let id = 100;
  const addMapPlace = vi.fn<OnlineApi['addMapPlace']>().mockImplementation(async (_slug, at) => ({
    place: mapPlace(++id, { ...at, suburbName: 'Ponsonby' }),
    locationCount: 1,
  }));
  const api = fakeOnline({
    getProfile: async () => PLAYER,
    getMapDraft: async () => ({ map, places }),
    addMapPlace,
    ...overrides,
  });
  const router = createMemoryRouter(
    [
      { path: '/maps/:id/edit', element: <EditMapPage /> },
      { path: '/maps', element: <h1>Maps</h1> },
    ],
    { initialEntries: [`/maps/${map.slug}/edit`] },
  );
  render(
    <OnlineProvider api={api}>
      <RouterProvider router={router} />
    </OnlineProvider>,
  );
  await waitFor(() => expect(screen.queryByText(/Connecting|Loading/)).not.toBeInTheDocument());
  return { addMapPlace, router, user: userEvent.setup() };
}

/** Clicks the sample map at a share of its width and height. */
function clickMap(x: number, y: number) {
  const map = screen.getByTestId('mock-editor-map');
  map.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 1000);
  fireEvent.click(map, { clientX: x * 1000, clientY: y * 1000 });
  return fractionToLatLng(AUCKLAND, x, y);
}

const choose = (n: number) => screen.getByRole('button', { name: new RegExp(`^${n}\\. `) });

describe('EditMapPage, adding places', () => {
  it('checks for Street View at a click, and saves the click with the panorama id', async () => {
    const answer = deferred<string | null>();
    street.verify.mockReturnValue(answer.promise);
    const { addMapPlace } = await open();

    const at = clickMap(0.3, 0.6);
    expect(await screen.findByText('Checking for Street View…')).toBeInTheDocument();
    expect(screen.getByTestId('editor-draft')).toBeInTheDocument();
    expect(addMapPlace).not.toHaveBeenCalled();
    await act(async () => answer.resolve('pano-9'));

    // The coordinates sent are the click’s.
    expect(street.verify).toHaveBeenCalledExactlyOnceWith(at);
    expect(addMapPlace).toHaveBeenCalledExactlyOnceWith('abcd2345', at, 'pano-9');
    expect(await screen.findByRole('button', { name: '1. Ponsonby' })).toBeInTheDocument();
    expect(screen.getByTestId('editor-place')).toBeInTheDocument();
    expect(screen.queryByTestId('editor-draft')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('pano-9');
  });

  it('keeps its status lines in the page while they are empty, so that the first words are read out', async () => {
    street.verify.mockReturnValue(deferred<string | null>().promise);
    await open();
    const lines = screen.getAllByRole('status').filter((line) => !line.textContent);
    expect(lines).toHaveLength(2); // one under the map, one in the settings
    // A line that is not rendered is no live region: an empty one only gives up its margin.
    for (const line of lines) {
      expect(line).toHaveClass('empty:m-0');
      expect(line).not.toHaveClass('empty:hidden');
    }

    clickMap(0.3, 0.6);
    expect(await screen.findByText('Checking for Street View…')).toBe(lines[0]);
  });

  it('two quick clicks make one check', async () => {
    street.verify.mockReturnValue(new Promise(() => {}));
    await open();

    clickMap(0.3, 0.6);
    clickMap(0.7, 0.2);
    await act(async () => {});

    expect(street.verify).toHaveBeenCalledTimes(1);
  });

  it('saves nothing where there is no Street View, and says what to do', async () => {
    street.verify.mockResolvedValue(null);
    const { addMapPlace } = await open();

    clickMap(0.5, 0.5);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No Street View within 25 m of that spot. Try closer to a road.',
    );
    expect(addMapPlace).not.toHaveBeenCalled();
    expect(screen.queryByTestId('editor-draft')).not.toBeInTheDocument();
  });

  it('says when Street View is failing', async () => {
    street.verify.mockRejectedValue(new PanoError('provider_down'));
    const { addMapPlace } = await open();

    clickMap(0.5, 0.5);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Street View isn’t answering. Try again later.',
    );
    expect(addMapPlace).not.toHaveBeenCalled();
  });

  it('says why the server would not take a place', async () => {
    await open({}, { addMapPlace: () => Promise.reject(new GameError('place_too_close')) });
    clickMap(0.5, 0.5);
    expect(await screen.findByRole('alert')).toHaveTextContent(/within 30 m/);
  });
});

describe('EditMapPage, looking at places', () => {
  it('selects a place in the list and on the map alike', async () => {
    const { user } = await open({ places: mapPlaces(3) });

    await user.click(choose(2));
    expect(choose(2)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    const discs = screen.getAllByTestId('editor-place');
    expect(discs[1].getAttribute('class')).not.toBe(discs[0].getAttribute('class'));

    await user.click(discs[2]);
    expect(choose(3)).toHaveAttribute('aria-pressed', 'true');
    expect(choose(2)).toHaveAttribute('aria-pressed', 'false');
  });

  it('makes no panorama until See the street, and one after three places', async () => {
    const places = mapPlaces(3);
    const { user } = await open({ places });
    await user.click(choose(1));
    expect(street.made).toBe(0);

    for (const n of [1, 2, 3]) {
      await user.click(choose(n));
      await user.click(screen.getByTestId('map-see-street'));
      expect(screen.getByTestId('pano')).toHaveAttribute(
        'data-target',
        JSON.stringify({ lat: places[n - 1].lat, lng: places[n - 1].lng }),
      );
    }

    expect(street.made).toBe(1);
    expect(screen.getByRole('heading', { name: 'The street at Suburb 3' })).toHaveFocus();
  });

  it.each([
    ['not_found', 'This street doesn’t load. Remove the place, or add one nearby.'],
    ['provider_down', 'Street View isn’t answering. Try again later.'],
  ] as const)('says when the street doesn’t show: %s', async (kind, text) => {
    const { user } = await open({ places: mapPlaces(1) });
    await user.click(choose(1));
    await user.click(screen.getByTestId('map-see-street'));

    act(() => street.props?.onError?.(new PanoError(kind)));

    expect(screen.getByRole('alert')).toHaveTextContent(text);
  });

  it('removes a place, puts its street out of sight and keeps the panorama', async () => {
    const removeMapPlace = vi
      .fn<OnlineApi['removeMapPlace']>()
      .mockResolvedValue({ locationCount: 1 });
    const { user } = await open({ places: mapPlaces(2) }, { removeMapPlace });
    await user.click(choose(1));
    await user.click(screen.getByTestId('map-see-street'));

    await user.click(screen.getByRole('button', { name: 'Remove' }));

    expect(removeMapPlace).toHaveBeenCalledExactlyOnceWith('abcd2345', 1);
    await waitFor(() => expect(screen.getAllByTestId('editor-place')).toHaveLength(1));
    expect(screen.queryByRole('heading', { name: /The street at/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('pano')).toBeInTheDocument();

    await user.click(choose(1));
    await user.click(screen.getByTestId('map-see-street'));
    expect(street.made).toBe(1);
  });

  it('warns of a stale place', async () => {
    const { user } = await open({ places: [mapPlace(1, { stale: true })] });
    await user.click(choose(1));
    expect(
      screen.getByText('Players say this street doesn’t load. Remove it, or add one nearby.'),
    ).toBeInTheDocument();
  });
});

describe('EditMapPage, settings', () => {
  it('saves the name and description', async () => {
    const updateMap = vi
      .fn<OnlineApi['updateMap']>()
      .mockImplementation(async (_slug, name, description) => draftMap({ name, description }));
    const { user } = await open({}, { updateMap });
    const name = screen.getByLabelText('Name');
    expect(name).toHaveValue('Volcano loop');

    await user.clear(name);
    await user.type(name, 'Cones{Enter}');

    expect(updateMap).toHaveBeenCalledExactlyOnceWith(
      'abcd2345',
      'Cones',
      'Around the cones, bottom to top.',
    );
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });

  it('keeps what is typed while the last words are being saved', async () => {
    const answer = deferred<CommunityMap>();
    const { user } = await open({}, { updateMap: () => answer.promise });
    await user.type(screen.getByLabelText('Name'), ' 2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.type(screen.getByLabelText('Name'), '3');
    await act(async () => answer.resolve(draftMap({ name: 'Volcano loop 2' })));

    expect(screen.getByText('Saved.')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Volcano loop 23');
  });

  it('explains a refused description under it', async () => {
    const { user } = await open(
      {},
      { updateMap: () => Promise.reject(new GameError('invalid_name')) },
    );
    await user.type(screen.getByLabelText('Description'), ' Rude');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByLabelText('Description')).toBeInvalid());
    expect(screen.getByLabelText('Name')).toBeValid();
  });

  it('keeps Publish shut under five places, with the reason', async () => {
    await open({ places: mapPlaces(3) });

    const publish = screen.getByTestId('map-publish');
    expect(publish).toHaveAccessibleName('Publish');
    expect(publish).toBeDisabled();
    expect(publish).toHaveAccessibleDescription(/five working places.*2 more to go/);
  });

  it('publishes: says so, gives the link and names a new badge', async () => {
    const publishMap = vi.fn<OnlineApi['publishMap']>().mockResolvedValue({
      map: communityMap({ isMine: true }),
      newBadges: [{ slug: 'first_map', name: 'Map maker', description: 'Publish a map.' }],
    });
    const { user } = await open({ places: mapPlaces(5) }, { publishMap });

    await user.click(screen.getByTestId('map-publish'));

    expect(publishMap).toHaveBeenCalledExactlyOnceWith('abcd2345', true);
    const said = await screen.findByText(/Published/);
    expect(said).toHaveTextContent('New badge: Map maker');
    expect(said).toHaveAttribute('role', 'status');
    expect(screen.getByRole('textbox', { name: 'Map link' })).toHaveValue(mapLink('abcd2345'));
    // The same button, so a player at the keyboard has not lost their place.
    expect(screen.getByRole('button', { name: 'Take off the list to edit' })).toHaveFocus();
  });

  it('saves a changed name before it publishes', async () => {
    const calls: string[] = [];
    const { user } = await open(
      { places: mapPlaces(5) },
      {
        updateMap: async (_slug, name) => {
          calls.push(`save ${name}`);
          return draftMap({ name });
        },
        publishMap: async () => {
          calls.push('publish');
          return { map: communityMap({ isMine: true }), newBadges: [] };
        },
      },
    );
    await user.type(screen.getByLabelText('Name'), ' 2');
    await user.click(screen.getByTestId('map-publish'));

    await screen.findByText(/Published/);
    expect(calls).toEqual(['save Volcano loop 2', 'publish']);
  });

  it('keeps the focus on the page when a map taken off the list is too small to publish', async () => {
    const { user } = await open(
      { map: communityMap({ isMine: true }), places: mapPlaces(4) },
      { publishMap: async () => ({ map: draftMap(), newBadges: [] }) },
    );

    await user.click(screen.getByTestId('map-unpublish'));

    expect(await screen.findByTestId('map-publish')).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Settings' })).toHaveFocus();
  });

  it('shows a published map read-only until it is taken off the list', async () => {
    const published = communityMap({ isMine: true });
    const publishMap = vi
      .fn<OnlineApi['publishMap']>()
      .mockResolvedValue({ map: draftMap(), newBadges: [] });
    const { user } = await open({ map: published, places: mapPlaces(5) }, { publishMap });

    // Said above the map, where a click does nothing.
    const locked = 'This map is on the list, so it’s locked. Take it off the list to change it.';
    expect(screen.getByText(locked)).toBeInTheDocument();
    expect(screen.queryByText(/Click the map to add a place/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.getByText('Volcano loop')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Map link' })).toBeInTheDocument();
    clickMap(0.5, 0.5);
    await act(async () => {});
    expect(street.verify).not.toHaveBeenCalled();
    await user.click(choose(1));
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Take off the list to edit' }));

    expect(publishMap).toHaveBeenCalledExactlyOnceWith('abcd2345', false);
    expect(await screen.findByLabelText('Name')).toHaveValue('Volcano loop');
    expect(screen.getByText(/Click the map to add a place/)).toBeInTheDocument();
    expect(screen.queryByText(locked)).not.toBeInTheDocument();
  });

  it('asks before it deletes the map', async () => {
    const deleteMap = vi.fn<OnlineApi['deleteMap']>().mockResolvedValue();
    const { router, user } = await open({}, { deleteMap });

    await user.click(screen.getByRole('button', { name: 'Delete map' }));
    const question = screen.getByRole('group', { name: /Delete “Volcano loop”/ });
    expect(within(question).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await user.click(within(question).getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Delete map' })).toHaveFocus();
    expect(deleteMap).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete map' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(deleteMap).toHaveBeenCalledExactlyOnceWith('abcd2345');
    await waitFor(() => expect(router.state.location.pathname).toBe('/maps'));
    expect(router.state.location.search).toBe('?sort=mine');
  });

  it('says when something did not work', async () => {
    const { user } = await open(
      { places: mapPlaces(5) },
      { publishMap: () => Promise.reject(new GameError('server_unavailable')) },
    );
    await user.click(screen.getByTestId('map-publish'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/can’t be reached/);
    expect(screen.getByTestId('map-publish')).toBeEnabled();
  });
});

describe('EditMapPage, opening', () => {
  it('edits nothing for a real server on sample views, whose checks are made up', async () => {
    Object.assign(config, { supabaseUrl: 'https://example.supabase.co' });
    const getMapDraft = vi.fn<OnlineApi['getMapDraft']>();
    await open({}, { getMapDraft });

    expect(screen.getByText(/Maps can’t be edited on sample views/)).toBeInTheDocument();
    expect(screen.queryByTestId('mock-editor-map')).not.toBeInTheDocument();
    expect(getMapDraft).not.toHaveBeenCalled();
  });

  it('says when the map is not the player’s or is unknown, and links to the maps', async () => {
    await open({}, { getMapDraft: () => Promise.reject(new GameError('unknown_map')) });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That map doesn’t exist, or it isn’t yours.',
    );
    expect(screen.getByRole('link', { name: 'See the maps' })).toHaveAttribute('href', '/maps');
    expect(screen.queryByTestId('mock-editor-map')).not.toBeInTheDocument();
  });

  it('says when the map doesn’t load, and loads it on a retry', async () => {
    const getMapDraft = vi
      .fn<OnlineApi['getMapDraft']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue({ map: draftMap(), places: [] });
    const { user } = await open({}, { getMapDraft });

    expect(await screen.findByRole('alert')).toHaveTextContent('The map didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('mock-editor-map')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Edit map' })).toHaveFocus();
  });
});
