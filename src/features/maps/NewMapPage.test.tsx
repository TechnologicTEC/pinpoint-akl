import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeOnline } from '../../test/helpers';
import { NewMapPage } from './NewMapPage';
import { draftMap, PLAYER } from './testMaps';

const config = vi.hoisted(() => ({ mapsProvider: 'mock', supabaseUrl: '' }));
vi.mock('../../app/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../app/config')>()),
  config,
}));

beforeEach(() => {
  Object.assign(config, { mapsProvider: 'mock', supabaseUrl: 'http://127.0.0.1:54321' });
});

function renderNew(createMap: OnlineApi['createMap'] = async () => draftMap()) {
  const create = vi.fn(createMap);
  const router = createMemoryRouter(
    [
      { path: '/maps/new', element: <NewMapPage /> },
      { path: '/maps', element: <h1>Maps</h1> },
      { path: '/maps/:id/edit', element: <h1>Editor</h1> },
    ],
    { initialEntries: ['/maps/new'] },
  );
  render(
    <OnlineProvider api={fakeOnline({ getProfile: async () => PLAYER, createMap: create })}>
      <RouterProvider router={router} />
    </OnlineProvider>,
  );
  return { create, router, user: userEvent.setup() };
}

const button = () => screen.getByRole('button', { name: 'Create map' });

describe('NewMapPage', () => {
  it('needs the server', () => {
    const router = createMemoryRouter([{ path: '/', element: <NewMapPage /> }]);
    render(
      <OnlineProvider api={null}>
        <RouterProvider router={router} />
      </OnlineProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'New map' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });

  it('offers no form on a deploy on sample views, which could not fill the map', async () => {
    config.supabaseUrl = 'https://abc.supabase.co';
    const { create } = renderNew();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Maps can’t be edited on sample views.',
    );
    expect(screen.getByRole('link', { name: 'See the maps' })).toHaveAttribute('href', '/maps');
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create map' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Give your map a name/)).not.toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it('makes one map from the name and description, and opens its editor', async () => {
    const made = deferred<CommunityMap>();
    const { create, router, user } = renderNew(() => made.promise);

    await user.type(await screen.findByLabelText('Name'), ' Māngere’s corners ');
    await user.type(screen.getByLabelText('Description'), 'Out west.');
    await user.dblClick(button());
    made.resolve(draftMap());

    expect(create).toHaveBeenCalledExactlyOnceWith("Māngere's corners", 'Out west.');
    await waitFor(() => expect(router.state.location.pathname).toBe('/maps/abcd2345/edit'));
  });

  it('does not open a map made after the player has left the page', async () => {
    const made = deferred<CommunityMap>();
    const { router, user } = renderNew(() => made.promise);
    await user.type(await screen.findByLabelText('Name'), 'Bays');
    await user.click(button());

    await act(() => router.navigate('/maps'));
    await act(async () => made.resolve(draftMap()));

    expect(router.state.location.pathname).toBe('/maps');
  });

  it('explains a name that can’t be used before the server is asked', async () => {
    const { create, user } = renderNew();

    await user.type(await screen.findByLabelText('Name'), 'ab');
    await user.click(button());

    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(/at least 3 characters/);
    expect(create).not.toHaveBeenCalled();
  });

  it('explains invalid_name from the server under the field it is about', async () => {
    const { user } = renderNew(() => Promise.reject(new GameError('invalid_name')));

    await user.type(await screen.findByLabelText('Name'), 'Rude');
    await user.click(button());

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(screen.getByLabelText('Description')).toBeValid();
  });

  it.each([
    ['rate_limited', /10 new maps in a day and 20 in all/],
    ['server_full', /server is full/],
    ['server_unavailable', /can’t be reached/],
  ] as const)('says why the map was not made: %s', async (code, text) => {
    const { user } = renderNew(() => Promise.reject(new GameError(code)));

    await user.type(await screen.findByLabelText('Name'), 'Bays');
    await user.click(button());

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(button()).toBeEnabled();
  });
});
