import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, GameError, type GameApi, type GameHandle } from '../lib/types';
import { TEST_MAPS, fakeApi } from '../test/helpers';
import { createServerLink } from '../online/serverLink';
import { createHybridApi } from './hybridApi';

const UUID = '3f2b8c1e-9a47-4d2b-b6e0-1c5f7a9d2e34';
const SHORT_ID = 'abc123xyz0';

const handle = (gameId: string): GameHandle => ({
  gameId,
  map: TEST_MAPS[0],
  settings: DEFAULT_SETTINGS,
});

function startFn(gameId: string) {
  return vi.fn<GameApi['startGame']>().mockResolvedValue(handle(gameId));
}

describe('createHybridApi', () => {
  it('a UUID game id goes to the server and a short id to the local backend, for all five game methods', async () => {
    const methods = () => ({
      getGame: vi.fn().mockResolvedValue(null),
      getRound: vi.fn().mockResolvedValue(null),
      submitGuess: vi.fn().mockResolvedValue(null),
      reportBadLocation: vi.fn().mockResolvedValue(null),
      getSummary: vi.fn().mockResolvedValue(null),
    });
    const server = methods();
    const local = methods();
    const api = createHybridApi({ server: fakeApi(server), local: fakeApi(local) });

    for (const [id, used, unused] of [
      [UUID, server, local],
      [SHORT_ID, local, server],
    ] as const) {
      vi.clearAllMocks();
      await api.getGame(id);
      await api.getRound(id);
      await api.submitGuess(id, 1, null);
      await api.reportBadLocation(id, 2);
      await api.getSummary(id);

      expect(used.getGame).toHaveBeenCalledWith(id);
      expect(used.getRound).toHaveBeenCalledWith(id);
      expect(used.submitGuess).toHaveBeenCalledWith(id, 1, null);
      expect(used.reportBadLocation).toHaveBeenCalledWith(id, 2);
      expect(used.getSummary).toHaveBeenCalledWith(id);
      for (const method of Object.values(unused)) expect(method).not.toHaveBeenCalled();
    }
  });

  it('takes only a whole UUID to be a server id', async () => {
    const getGame = vi.fn().mockResolvedValue(null);
    const api = createHybridApi({ server: fakeApi(), local: fakeApi({ getGame }) });

    for (const id of [`x${UUID}`, `${UUID}0`, UUID.replaceAll('-', '')]) await api.getGame(id);

    expect(getGame).toHaveBeenCalledTimes(3);
  });

  it('listMaps marks maps the server has online and fills the rest from the local backend', async () => {
    const online = { ...TEST_MAPS[0], locationCount: 900, online: true };
    const short = { ...TEST_MAPS[1], locationCount: 3, online: false };
    const api = createHybridApi({
      server: fakeApi({ listMaps: () => Promise.resolve([short, online]) }),
      local: fakeApi({ listMaps: () => Promise.resolve(TEST_MAPS) }),
    });

    await expect(api.listMaps()).resolves.toEqual([
      online,
      ...TEST_MAPS.slice(1).map((map) => ({ ...map, online: false })),
    ]);
  });

  it('listMaps falls back to the local list when the server is unavailable', async () => {
    const api = createHybridApi({
      server: fakeApi({
        listMaps: () => Promise.reject(new GameError('server_unavailable')),
      }),
      local: fakeApi({ listMaps: () => Promise.resolve(TEST_MAPS) }),
    });

    await expect(api.listMaps()).resolves.toEqual(
      TEST_MAPS.map((map) => ({ ...map, online: false })),
    );
  });

  it('listMaps passes any other error through', async () => {
    const error = new GameError('not_signed_in');
    const api = createHybridApi({
      server: fakeApi({ listMaps: () => Promise.reject(error) }),
      local: fakeApi({ listMaps: () => Promise.resolve(TEST_MAPS) }),
    });

    await expect(api.listMaps()).rejects.toBe(error);
  });

  it('startGame uses the server when it can', async () => {
    const server = startFn(UUID);
    const api = createHybridApi({ server: fakeApi({ startGame: server }), local: fakeApi() });

    await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(UUID));
    expect(server).toHaveBeenCalledWith('west', DEFAULT_SETTINGS);
  });

  it.each([
    'server_unavailable',
    'no_locations',
    'unknown_map',
    'rate_limited',
    'server_full',
  ] as const)(
    'startGame falls back to local on %s',
    async (code) => {
      const local = startFn(SHORT_ID);
      const api = createHybridApi({
        server: fakeApi({ startGame: () => Promise.reject(new GameError(code)) }),
        local: fakeApi({ startGame: local }),
      });

      await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(SHORT_ID));
      expect(local).toHaveBeenCalledWith('west', DEFAULT_SETTINGS);
    },
  );

  it.each(['server_unavailable', 'rate_limited', 'server_full', 'unknown_map'] as const)(
    'a rate_limited start is played in the browser, a community map’s is not: %s',
    async (code) => {
      const error = new GameError(code);
      const local = startFn(SHORT_ID);
      const server = vi.fn<GameApi['startGame']>().mockRejectedValue(error);
      const api = createHybridApi({
        server: fakeApi({ startGame: server }),
        local: fakeApi({ startGame: local }),
        now: () => 0,
      });

      await expect(api.startGame('k7m2p9qx', DEFAULT_SETTINGS)).rejects.toBe(error);
      await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(SHORT_ID));
      // Nor while the server is known to be down.
      await expect(api.startGame('k7m2p9qx', DEFAULT_SETTINGS)).rejects.toBe(error);

      expect(local).toHaveBeenCalledExactlyOnceWith('west', DEFAULT_SETTINGS);
    },
  );

  it('startGame passes invalid_settings through without falling back', async () => {
    const error = new GameError('invalid_settings');
    const local = startFn(SHORT_ID);
    const api = createHybridApi({
      server: fakeApi({ startGame: () => Promise.reject(error) }),
      local: fakeApi({ startGame: local }),
    });

    await expect(api.startGame('west', DEFAULT_SETTINGS)).rejects.toBe(error);
    expect(local).not.toHaveBeenCalled();
  });

  it('after server_unavailable, the next start within 60 s does not call the server; after 60 s it does', async () => {
    let time = 1_000;
    const server = startFn(UUID).mockRejectedValueOnce(new GameError('server_unavailable'));
    const local = startFn(SHORT_ID);
    const api = createHybridApi({
      server: fakeApi({ startGame: server }),
      local: fakeApi({ startGame: local }),
      now: () => time,
    });
    await api.startGame('west', DEFAULT_SETTINGS);

    time += 59_999;
    await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(SHORT_ID));
    expect(server).toHaveBeenCalledTimes(1);

    time += 1;
    await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(UUID));
    expect(server).toHaveBeenCalledTimes(2);
  });

  it('tells the site when the server is lost: from a start and from the list of maps', async () => {
    const lost = () => Promise.reject(new GameError('server_unavailable'));
    for (const use of [
      (api: GameApi) => api.startGame('west', DEFAULT_SETTINGS),
      (api: GameApi) => api.listMaps(),
    ]) {
      const link = createServerLink();
      const heard = vi.fn();
      link.subscribe(heard);
      const api = createHybridApi({
        server: fakeApi({ startGame: lost, listMaps: lost }),
        local: fakeApi({
          startGame: startFn(SHORT_ID),
          listMaps: () => Promise.resolve(TEST_MAPS),
        }),
        link,
      });

      await use(api);

      expect(heard.mock.calls).toEqual([[false]]);
    }
  });

  it('goes back to the server as soon as it has answered anything', async () => {
    const link = createServerLink();
    const server = startFn(UUID).mockRejectedValueOnce(new GameError('server_unavailable'));
    const api = createHybridApi({
      server: fakeApi({ startGame: server }),
      local: fakeApi({ startGame: startFn(SHORT_ID) }),
      now: () => 0,
      link,
    });
    await api.startGame('west', DEFAULT_SETTINGS);

    link.report(true);

    await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(UUID));
  });

  it('asks a server that is known to be down for nothing, maps included', async () => {
    const link = createServerLink();
    let time = 0;
    const listMaps = vi.fn<GameApi['listMaps']>().mockResolvedValue([]);
    const api = createHybridApi({
      server: fakeApi({ listMaps }),
      local: fakeApi({
        startGame: startFn(SHORT_ID),
        listMaps: () => Promise.resolve(TEST_MAPS),
      }),
      now: () => time,
      link,
    });
    link.report(false); // the site could not connect

    await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(SHORT_ID));
    await expect(api.listMaps()).resolves.toEqual(
      TEST_MAPS.map((map) => ({ ...map, online: false })),
    );
    expect(listMaps).not.toHaveBeenCalled();

    time = 60_000;
    await api.listMaps();
    expect(listMaps).toHaveBeenCalledTimes(1);
  });

  it('a map the server cannot deal does not keep the next start from the server', async () => {
    const server = startFn(UUID).mockRejectedValueOnce(new GameError('no_locations'));
    const api = createHybridApi({
      server: fakeApi({ startGame: server }),
      local: fakeApi({ startGame: startFn(SHORT_ID) }),
      now: () => 0,
    });
    await api.startGame('waiheke', DEFAULT_SETTINGS);

    await expect(api.startGame('west', DEFAULT_SETTINGS)).resolves.toEqual(handle(UUID));
  });

  it('startGame with a challenge slug never falls back', async () => {
    const error = new GameError('server_unavailable');
    const server = vi.fn<GameApi['startGame']>().mockRejectedValue(error);
    const local = startFn(SHORT_ID);
    const api = createHybridApi({
      server: fakeApi({ startGame: server }),
      local: fakeApi({ startGame: local }),
      now: () => 0,
    });

    await expect(api.startGame('west', DEFAULT_SETTINGS, 'abcd2345')).rejects.toBe(error);
    expect(local).not.toHaveBeenCalled();

    // Nor while other starts are going straight to the local backend.
    await api.startGame('west', DEFAULT_SETTINGS);
    await expect(api.startGame('west', DEFAULT_SETTINGS, 'abcd2345')).rejects.toBe(error);
    expect(server).toHaveBeenLastCalledWith('west', DEFAULT_SETTINGS, 'abcd2345');
    expect(local).toHaveBeenCalledTimes(1);
  });
});
