import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import {
  DEFAULT_SETTINGS,
  GameError,
  type GameApi,
  type GameHandle,
  type MapInfo,
} from '../../lib/types';
import { OnlineProvider, useOnline } from '../../online/OnlineProvider';
import { deferred, fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { communityMap, PLAYER } from '../maps/testMaps';
import PlayPage from './PlayPage';

const started: GameHandle = { gameId: 'g-7', map: TEST_MAPS[0], settings: DEFAULT_SETTINGS };

const LOCAL_NOTE = 'Not on the leaderboards yet. This game stays in this browser.';

function renderPlay(
  overrides: Partial<GameApi> = {},
  online: OnlineApi | null = null,
  address = '/play',
) {
  const api = fakeApi({
    listMaps: vi.fn<GameApi['listMaps']>().mockResolvedValue(TEST_MAPS),
    startGame: vi.fn<GameApi['startGame']>().mockResolvedValue(started),
    ...overrides,
  });
  const router = createMemoryRouter(
    [
      { path: '/', element: <h1>Home page</h1> },
      { path: '/play', element: <PlayPage /> },
      { path: '/game/:gameId', element: <h1>Game screen</h1> },
    ],
    { initialEntries: [address] },
  );
  render(
    <ApiProvider api={api}>
      <OnlineProvider api={online}>
        <RouterProvider router={router} />
      </OnlineProvider>
    </ApiProvider>,
  );
  return { api, router, user: userEvent.setup() };
}

const card = (slug: string) => screen.getByTestId(`map-card-${slug}`);
const movement = (value: string) => screen.getByTestId(`movement-${value}`);

describe('PlayPage', () => {
  it('asks for the maps again once the server is back, with the old list up until then', async () => {
    const offlineMaps = TEST_MAPS.map((map) => ({ ...map, online: false }));
    const onlineMaps = deferred<MapInfo[]>();
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockResolvedValueOnce(offlineMaps)
      .mockReturnValueOnce(onlineMaps.promise);
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue({ nickname: 'Tūī' } as Profile);
    const retry = { now: () => {} };
    function Retry() {
      const online = useOnline();
      useEffect(() => {
        retry.now = online.retry;
      });
      return null;
    }
    const online = fakeOnline({ getProfile });
    render(
      <ApiProvider api={fakeApi({ listMaps })}>
        <OnlineProvider api={online}>
          <Retry />
          <MemoryRouter>
            <PlayPage />
          </MemoryRouter>
        </OnlineProvider>
      </ApiProvider>,
    );
    await screen.findByTestId('map-card-auckland');
    expect(listMaps).toHaveBeenCalledTimes(1);

    await act(async () => retry.now());

    expect(listMaps).toHaveBeenCalledTimes(2);
    expect(card('auckland')).toBeInTheDocument();

    await act(async () =>
      onlineMaps.resolve(TEST_MAPS.map((map) => ({ ...map, online: true }))),
    );
    expect(card('auckland')).not.toHaveTextContent(LOCAL_NOTE);
    expect(screen.getByTestId('challenge-create')).toBeInTheDocument();
    expect(listMaps).toHaveBeenCalledTimes(2);
  });

  it('shows a loading state, then a card for each map with its name, description and count', async () => {
    const maps = deferred<MapInfo[]>();
    renderPlay({ listMaps: () => maps.promise });

    expect(screen.getByRole('status')).toHaveTextContent('Loading maps');
    expect(screen.queryByTestId('map-card-auckland')).not.toBeInTheDocument();
    expect(screen.getByTestId('start-game')).toBeDisabled();

    maps.resolve(TEST_MAPS);
    await screen.findByTestId('map-card-auckland');

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^map-card-/)).toHaveLength(8);
    for (const map of TEST_MAPS) {
      const mapCard = within(card(map.slug));
      expect(mapCard.getByText(map.name)).toBeInTheDocument();
      expect(mapCard.getByText(map.description)).toBeInTheDocument();
      expect(mapCard.getByText(`${map.locationCount} locations`)).toBeInTheDocument();
    }
  });

  it('writes a count of one in the singular', async () => {
    renderPlay({ listMaps: async () => [{ ...TEST_MAPS[0], locationCount: 1 }] });

    expect(
      within(await screen.findByTestId('map-card-auckland')).getByText('1 location'),
    ).toBeInTheDocument();
  });

  it('says so when there are no maps, and keeps the start button disabled', async () => {
    renderPlay({ listMaps: async () => [] });

    expect(await screen.findByText('There are no maps to play yet.')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByTestId('start-game')).toBeDisabled();
  });

  it('starts on All Auckland, moving, with the timer off, and says so to assistive technology', async () => {
    renderPlay();
    await screen.findByTestId('map-card-auckland');

    expect(card('auckland')).toHaveAttribute('aria-pressed', 'true');
    for (const map of TEST_MAPS.slice(1)) {
      expect(card(map.slug)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(movement('move')).toHaveAttribute('aria-pressed', 'true');
    expect(movement('nomove')).toHaveAttribute('aria-pressed', 'false');
    expect(movement('nmpz')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('timer-select')).toHaveDisplayValue('Off');
    expect(screen.getByRole('group', { name: 'Map' })).toContainElement(card('auckland'));
    expect(screen.getByRole('group', { name: 'Movement' })).toContainElement(movement('move'));
    expect(screen.getByLabelText('Round timer')).toBe(screen.getByTestId('timer-select'));
  });

  it('falls back to the first map when the list has no All Auckland', async () => {
    const { api, user } = renderPlay({ listMaps: async () => TEST_MAPS.slice(4) });
    await screen.findByTestId('map-card-west');

    expect(card('west')).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('start-game'));
    expect(api.startGame).toHaveBeenCalledWith('west', DEFAULT_SETTINGS, undefined);
  });

  it('starts a default game when nothing is changed', async () => {
    const { api, router, user } = renderPlay();
    await screen.findByTestId('map-card-auckland');

    await user.click(screen.getByTestId('start-game'));

    expect(api.startGame).toHaveBeenCalledWith('auckland', DEFAULT_SETTINGS, undefined);
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-7'));
  });

  it('starts the chosen map with the chosen movement and timer, then opens the game', async () => {
    const { api, router, user } = renderPlay();
    await screen.findByTestId('map-card-auckland');

    await user.click(card('west'));
    await user.click(movement('nomove'));
    await user.selectOptions(screen.getByTestId('timer-select'), '60');

    expect(card('west')).toHaveAttribute('aria-pressed', 'true');
    expect(card('auckland')).toHaveAttribute('aria-pressed', 'false');
    expect(movement('nomove')).toHaveAttribute('aria-pressed', 'true');
    expect(movement('move')).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByTestId('start-game'));

    expect(api.startGame).toHaveBeenCalledTimes(1);
    expect(api.startGame).toHaveBeenCalledWith(
      'west',
      { movement: 'nomove', timeLimitS: 60, rounds: 5 },
      undefined,
    );
    expect(await screen.findByRole('heading', { name: 'Game screen' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/game/g-7');
  });

  it('offers the timer choices Off, 30 s, 1 min, 2 min and 5 min', async () => {
    const { api, user } = renderPlay();
    await screen.findByTestId('map-card-auckland');
    const timer = screen.getByTestId('timer-select');

    const options = within(timer).getAllByRole('option') as HTMLOptionElement[];
    expect(options.map((option) => option.textContent)).toEqual([
      'Off',
      '30 s',
      '1 min',
      '2 min',
      '5 min',
    ]);
    expect(options.map((option) => option.value)).toEqual(['off', '30', '60', '120', '300']);

    await user.selectOptions(timer, '300');
    await user.selectOptions(timer, 'off');
    await user.click(screen.getByTestId('start-game'));
    expect(api.startGame).toHaveBeenCalledWith('auckland', DEFAULT_SETTINGS, undefined);
  });

  it('explains the selected movement option in one line', async () => {
    const { user } = renderPlay();
    await screen.findByTestId('map-card-auckland');
    const explanation = screen.getByTestId('movement-explanation');

    expect(movement('move')).toHaveTextContent('Moving');
    expect(movement('nomove')).toHaveTextContent('No moving');
    expect(movement('nmpz')).toHaveTextContent('Fixed view');

    const whenMoving = explanation.textContent;
    await user.click(movement('nomove'));
    const whenNotMoving = explanation.textContent;
    await user.click(movement('nmpz'));
    const whenFixed = explanation.textContent;

    expect(new Set([whenMoving, whenNotMoving, whenFixed]).size).toBe(3);
    for (const line of [whenMoving, whenNotMoving, whenFixed]) {
      expect(line).toMatch(/\S/);
    }
  });

  it('shows a busy button while the game is being created and ignores a second press', async () => {
    const pending = deferred<GameHandle>();
    const { api, router, user } = renderPlay({
      startGame: vi.fn<GameApi['startGame']>().mockReturnValue(pending.promise),
    });
    await screen.findByTestId('map-card-auckland');
    const start = screen.getByTestId('start-game');

    await user.click(start);
    expect(start).toHaveAttribute('aria-busy', 'true');
    await user.click(start);
    expect(api.startGame).toHaveBeenCalledTimes(1);

    pending.resolve(started);
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-7'));
  });

  it('shows an alert when the game cannot be created and leaves the button usable', async () => {
    const startGame = vi
      .fn<GameApi['startGame']>()
      .mockRejectedValueOnce(new Error('no locations'))
      .mockResolvedValue(started);
    const { router, user } = renderPlay({ startGame });
    await screen.findByTestId('map-card-auckland');
    const start = screen.getByTestId('start-game');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(start);
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t start/i);
    expect(start).not.toHaveAttribute('aria-busy', 'true');
    expect(start).toBeEnabled();
    expect(router.state.location.pathname).toBe('/play');

    await user.click(start);
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-7'));
    expect(startGame).toHaveBeenCalledTimes(2);
  });

  it('says to choose another map when the chosen one has no locations', async () => {
    const { user } = renderPlay({
      startGame: vi.fn<GameApi['startGame']>().mockRejectedValue(new GameError('no_locations')),
    });
    await screen.findByTestId('map-card-auckland');

    await user.click(screen.getByTestId('start-game'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /no locations yet. Choose another map/,
    );
  });

  it('shows an alert when the maps cannot be loaded, and loads them on a retry', async () => {
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(TEST_MAPS);
    const { user } = renderPlay({ listMaps });

    expect(await screen.findByRole('alert')).toHaveTextContent(/maps didn’t load/i);
    expect(screen.queryByTestId('map-card-auckland')).not.toBeInTheDocument();
    expect(screen.getByTestId('start-game')).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('map-card-auckland')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(listMaps).toHaveBeenCalledTimes(2);
    // The button has gone, and the focus with it.
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('asks for the maps again once connected, when the list it holds was made without the server', async () => {
    const profile = deferred<Profile>();
    const onlineMaps = TEST_MAPS.map((map) => ({ ...map, online: true }));
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockResolvedValueOnce(TEST_MAPS.map((map) => ({ ...map, online: false })))
      .mockResolvedValue(onlineMaps);
    renderPlay({ listMaps }, fakeOnline({ getProfile: () => profile.promise }));
    await screen.findByTestId('map-card-auckland');
    expect(listMaps).toHaveBeenCalledTimes(1);

    await act(async () => profile.resolve(PLAYER));

    expect(listMaps).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(LOCAL_NOTE)).not.toBeInTheDocument();
  });

  it('does not ask again once connected when the server had already answered', async () => {
    const profile = deferred<Profile>();
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockResolvedValue(TEST_MAPS.map((map) => ({ ...map, online: true })));
    renderPlay({ listMaps }, fakeOnline({ getProfile: () => profile.promise }));
    await screen.findByTestId('map-card-auckland');

    await act(async () => profile.resolve(PLAYER));

    expect(listMaps).toHaveBeenCalledTimes(1);
  });

  it('reaches every control with Tab, in reading order', async () => {
    const { user } = renderPlay();
    await screen.findByTestId('map-card-auckland');

    const order = [
      ...TEST_MAPS.map((map) => `map-card-${map.slug}`),
      'movement-move',
      'movement-nomove',
      'movement-nmpz',
      'timer-select',
      'start-game',
    ];
    for (const testId of order) {
      await user.tab();
      expect(screen.getByTestId(testId)).toHaveFocus();
    }
  });

  it('activates cards, movement options and the start button with Enter or Space', async () => {
    const { api, user } = renderPlay();
    await screen.findByTestId('map-card-auckland');

    card('west').focus();
    await user.keyboard('{Enter}');
    expect(card('west')).toHaveAttribute('aria-pressed', 'true');

    card('south').focus();
    await user.keyboard(' ');
    expect(card('south')).toHaveAttribute('aria-pressed', 'true');

    movement('nomove').focus();
    await user.keyboard('{Enter}');
    expect(movement('nomove')).toHaveAttribute('aria-pressed', 'true');

    movement('nmpz').focus();
    await user.keyboard(' ');
    expect(movement('nmpz')).toHaveAttribute('aria-pressed', 'true');

    screen.getByTestId('start-game').focus();
    await user.keyboard('{Enter}');
    expect(api.startGame).toHaveBeenCalledWith(
      'south',
      { movement: 'nmpz', timeLimitS: null, rounds: 5 },
      undefined,
    );
  });

  // All Auckland and City Centre are on the server; the rest are not.
  const mixedMaps = TEST_MAPS.map((map, index) => ({ ...map, online: index < 2 }));

  it('the picker notes under a map that is not online: "Not on the leaderboards yet. This game stays in this browser."', async () => {
    const getProfile = vi.fn().mockResolvedValue({ nickname: 'Tūī' } as Profile);
    renderPlay({ listMaps: async () => mixedMaps }, fakeOnline({ getProfile }));
    await screen.findByTestId('map-card-auckland');

    await waitFor(() => expect(screen.getAllByText(LOCAL_NOTE)).toHaveLength(6));
    for (const map of mixedMaps) {
      const note = within(card(map.slug)).queryByText(LOCAL_NOTE);
      if (map.online) expect(note).not.toBeInTheDocument();
      else expect(note).toBeInTheDocument();
    }
  });

  it.each([
    ['there is no server', null],
    [
      'the server cannot be reached',
      fakeOnline({ getProfile: () => Promise.reject(new GameError('server_unavailable')) }),
    ],
    ['the server has not answered yet', fakeOnline({ getProfile: () => new Promise(() => {}) })],
  ])('notes nothing under the maps while %s', async (_when, online) => {
    renderPlay({ listMaps: async () => mixedMaps }, online);
    await screen.findByTestId('map-card-auckland');
    await act(async () => {});

    expect(screen.queryByText(LOCAL_NOTE)).not.toBeInTheDocument();
  });

  it('challenges a friend to the chosen map and settings, only where the map is online', async () => {
    const getProfile = vi.fn().mockResolvedValue({ nickname: 'Tūī' } as Profile);
    const createChallenge = vi.fn().mockResolvedValue({ slug: 'abcd2345' });
    const { user } = renderPlay(
      { listMaps: async () => mixedMaps },
      fakeOnline({ getProfile, createChallenge }),
    );
    await screen.findByTestId('challenge-create');

    await user.click(card('west'));
    expect(screen.queryByTestId('challenge-create')).not.toBeInTheDocument();

    await user.click(card('city-centre'));
    await user.click(movement('nmpz'));
    await user.selectOptions(screen.getByTestId('timer-select'), '30');
    await user.click(screen.getByTestId('challenge-create'));

    expect(createChallenge).toHaveBeenCalledWith('city-centre', {
      movement: 'nmpz',
      timeLimitS: 30,
      rounds: 5,
    });
  });

  it('starts with the map and settings it was sent with', async () => {
    const { api, router, user } = renderPlay();
    const settings = { movement: 'nomove', timeLimitS: 120, rounds: 5 } as const;
    await act(() => router.navigate('/'));
    await act(() => router.navigate('/play', { state: { mapSlug: 'east', settings } }));
    await screen.findByTestId('map-card-east');

    expect(card('east')).toHaveAttribute('aria-pressed', 'true');
    expect(movement('nomove')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('timer-select')).toHaveDisplayValue('2 min');

    await user.click(screen.getByTestId('start-game'));
    expect(api.startGame).toHaveBeenCalledWith('east', settings, undefined);
  });

  // The daily's limit is 180 s, and the server allows any from 10 to 600.
  it.each([
    [180, '3 min', ['Off', '30 s', '1 min', '2 min', '3 min', '5 min']],
    [45, '45 s', ['Off', '30 s', '45 s', '1 min', '2 min', '5 min']],
  ])('shows and keeps a sent time limit of %i s as "%s"', async (timeLimitS, label, labels) => {
    const { api, router, user } = renderPlay();
    const settings = { movement: 'move', timeLimitS, rounds: 5 } as const;
    await act(() => router.navigate('/'));
    await act(() => router.navigate('/play', { state: { mapSlug: 'east', settings } }));
    await screen.findByTestId('map-card-east');
    const timer = screen.getByTestId('timer-select');

    // Coming to the page again, now with nothing sent, leaves the choice as it was.
    await act(() => router.navigate('/play'));

    expect(timer).toHaveDisplayValue(label);
    const options = within(timer).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(labels);

    await user.click(screen.getByTestId('start-game'));
    expect(api.startGame).toHaveBeenCalledWith('east', settings, undefined);
  });

  it('a start that resolves after the player has left the page does not navigate', async () => {
    const pending = deferred<GameHandle>();
    const { router, user } = renderPlay({
      startGame: vi.fn<GameApi['startGame']>().mockReturnValue(pending.promise),
    });
    await screen.findByTestId('map-card-auckland');
    await user.click(screen.getByTestId('start-game'));

    await act(() => router.navigate('/'));
    await act(async () => pending.resolve(started));

    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole('heading', { name: 'Home page' })).toBeInTheDocument();
  });
});

describe('PlayPage, sent with a community map', () => {
  const onlineMaps = TEST_MAPS.map((map) => ({ ...map, online: true }));
  const volcanoes = communityMap({ slug: 'k7m2p9qx', name: 'Volcano loop' });
  const ADDRESS = '/play?map=k7m2p9qx';

  function renderSent(
    online: Partial<OnlineApi> = {},
    { address = ADDRESS, ...games }: Partial<GameApi> & { address?: string } = {},
  ) {
    const getMap = vi.fn<OnlineApi['getMap']>().mockResolvedValue(volcanoes);
    const api = fakeOnline({ getProfile: async () => PLAYER, getMap, ...online });
    return { getMap, ...renderPlay({ listMaps: async () => onlineMaps, ...games }, api, address) };
  }

  it('shows it first and chosen, with its maker, and starts it', async () => {
    const { api, getMap, user } = renderSent();

    const first = await screen.findByTestId('map-card-k7m2p9qx');
    expect(getMap).toHaveBeenCalledExactlyOnceWith('k7m2p9qx');
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(first).toHaveTextContent('by Kererū');
    expect(await screen.findByTestId('map-card-auckland')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByTestId(/^map-card-/)[0]).toBe(first);

    await user.click(screen.getByTestId('start-game'));
    expect(api.startGame).toHaveBeenCalledWith('k7m2p9qx', DEFAULT_SETTINGS, undefined);
  });

  it('offers Suburb Streak on it', async () => {
    renderSent();

    expect(
      await screen.findByRole('link', { name: 'Play Suburb Streak on this map' }),
    ).toHaveAttribute('href', '/streak?map=k7m2p9qx');
  });

  it('challenges a friend to it', async () => {
    const createChallenge = vi.fn<OnlineApi['createChallenge']>(() => new Promise(() => {}));
    const { user } = renderSent({ createChallenge });

    await screen.findByTestId('map-card-k7m2p9qx');
    await user.click(screen.getByTestId('challenge-create'));

    expect(createChallenge).toHaveBeenCalledWith('k7m2p9qx', DEFAULT_SETTINGS);
  });

  it('takes a community map from the router state too', async () => {
    const { router } = renderSent({}, { address: '/' });
    await act(() => router.navigate('/play', { state: { mapSlug: 'k7m2p9qx' } }));

    expect(await screen.findByTestId('map-card-k7m2p9qx')).toHaveAttribute('aria-pressed', 'true');
  });

  it('chooses an official map named in the address, and asks the server for none', async () => {
    const { getMap } = renderSent({}, { address: '/play?map=west' });

    expect(await screen.findByTestId('map-card-west')).toHaveAttribute('aria-pressed', 'true');
    expect(getMap).not.toHaveBeenCalled();
  });

  it('starts nothing else while it loads', async () => {
    const map = deferred<typeof volcanoes>();
    renderSent({ getMap: () => map.promise });

    await screen.findByTestId('map-card-auckland');
    expect(screen.getByTestId('start-game')).toBeDisabled();
    expect(card('auckland')).toHaveAttribute('aria-pressed', 'false');

    await act(async () => map.resolve(volcanoes));
    expect(screen.getByTestId('start-game')).toBeEnabled();
  });

  it.each([
    ['unknown', () => Promise.reject(new GameError('unknown_map'))],
    ['not playable', async () => ({ ...volcanoes, online: false })],
  ])('says when it has gone (%s), and keeps the official maps', async (_how, getMap) => {
    renderSent({ getMap });

    expect(await screen.findByRole('alert')).toHaveTextContent('That map can’t be played any more.');
    expect(await screen.findByTestId('map-card-auckland')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId(/^map-card-/)).toHaveLength(8);
    expect(screen.queryByRole('link', { name: /Suburb Streak/ })).not.toBeInTheDocument();
  });

  it('says when it doesn’t load, and loads it on a retry with the focus on the heading', async () => {
    const getMap = vi
      .fn<OnlineApi['getMap']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(volcanoes);
    const { user } = renderSent({ getMap });

    expect(await screen.findByRole('alert')).toHaveTextContent('That map didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('map-card-k7m2p9qx')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('asks a server from before community maps for none', async () => {
    const { getMap } = renderSent({ getProfile: async () => ({ nickname: 'Tūī' }) as Profile });

    expect(await screen.findByRole('alert')).toHaveTextContent('That map didn’t load.');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(getMap).not.toHaveBeenCalled();
  });

  it.each([
    ['rate_limited', 'That’s a lot of games for one day. Try again tomorrow.'],
    [
      'server_full',
      'The game server is full right now. You can still play a solo game on an official map.',
    ],
    ['unknown_map', 'That map can’t be played any more. Choose another one.'],
  ] as const)('says why it did not start: %s', async (code, message) => {
    const { user } = renderSent({}, { startGame: () => Promise.reject(new GameError(code)) });
    await screen.findByTestId('map-card-k7m2p9qx');

    await user.click(screen.getByTestId('start-game'));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });
});
