import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, asAnon, asUser, closePools, newUser, overlap, rpc, rpcError } from './helpers';
import { broadcasts, joinAll, makeLobby, S90, type State } from './party';

const CREATE = { p_mode: 'classic', p_map_slug: 'central', p_settings: S90 };
const LOBBY_LOCK = 'select from app.lobbies where id = any ($1) for update';

let a: string;
let b: string;
let c: string;

beforeAll(async () => {
  await resetPool();
  await seedPool(await makeAdmin(), { bySlug: { waiheke: 20 } }); // too few for Waiheke to be online
});
beforeEach(async () => {
  [a, b, c] = [await newUser(), await newUser(), await newUser()];
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const join = (uid: string, code: string) => rpc<State>(uid, 'join_lobby', { p_code: code });
const leave = (uid: string, lobbyId: string) =>
  rpc<boolean>(uid, 'leave_lobby', { p_lobby_id: lobbyId });
const stateOf = (uid: string, lobbyId: string) =>
  rpc<State>(uid, 'get_lobby_state', { p_lobby_id: lobbyId });
const updateArgs = (lobbyId: string, changes: Record<string, unknown> = {}) => ({
  p_lobby_id: lobbyId,
  ...CREATE,
  ...changes,
});
const update = (uid: string, lobbyId: string, changes: Record<string, unknown>) =>
  rpc<State>(uid, 'update_lobby', updateArgs(lobbyId, changes));
const setTeam = (lobbyId: string, team: number | null) => ({ p_lobby_id: lobbyId, p_team: team });

const ids = (s: State) => s.members.map((m) => m.player_id);
const teams = (s: State) => s.members.map((m) => m.team);

/** A lobby's row, for looking at one that has nobody left to ask. */
async function lobbyRow(
  lobbyId: string,
): Promise<{ status: string; host_id: string; version: number }> {
  const { rows } = await admin.query<{ status: string; host_id: string; version: number }>(
    'select status, host_id, version::int from app.lobbies where id = $1',
    [lobbyId],
  );
  return rows[0];
}

async function setStatus(lobbyId: string, status: string): Promise<void> {
  await admin.query('update app.lobbies set status = $2 where id = $1', [lobbyId, status]);
}

/** Delete these players' accounts, all at once. */
async function deleteAccounts(uids: string[]): Promise<void> {
  await admin.query('delete from auth.users where id = any ($1)', [uids]);
}

/** Put the last time these members asked for the lobby's state this many seconds back. */
async function unseenFor(seconds: number, uids: string[]): Promise<void> {
  await admin.query(
    `update app.lobby_players set seen_at = now() - make_interval(secs => $2)
     where player_id = any ($1)`,
    [uids, seconds],
  );
}

// Making a lobby ----------------------------------------------------------------------------------

test('create_lobby makes the caller host of an open lobby with a 6-character code', async () => {
  const s = await rpc<State>(a, 'create_lobby', CREATE);
  expect(s.lobby).toMatchObject({
    host_id: a,
    mode: 'classic',
    status: 'open',
    version: 1,
    settings: S90,
  });
  expect(s.lobby.map).toMatchObject({ slug: 'central', online: true });
  expect(s.lobby.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  expect(s.members).toEqual([
    expect.objectContaining({
      player_id: a,
      is_host: true,
      is_me: true,
      ready: false,
      team: null,
      level: 1,
    }),
  ]);
  expect(s.match).toBeNull();
  expect(Date.parse(s.server_now)).not.toBeNaN();
});

test.each([
  [{ p_mode: 'chess' }, 'invalid_settings'],
  [{ p_mode: null }, 'invalid_settings'],
  [{ p_map_slug: 'nowhere' }, 'unknown_map'],
  // A live round always has a limit.
  [{ p_settings: { movement: 'move', time_limit_s: null, rounds: 5 } }, 'invalid_settings'],
  [{ p_settings: { movement: 'move', time_limit_s: 9, rounds: 5 } }, 'invalid_settings'],
])('create_lobby refuses %j', async (changes, code) => {
  expect(await rpcError(a, 'create_lobby', { ...CREATE, ...changes })).toBe(code);
});

test('create_lobby refuses a map that is not online', async () => {
  expect(await rpcError(a, 'create_lobby', { ...CREATE, p_map_slug: 'waiheke' })).toBe(
    'no_locations',
  );
});

test('a team_duel lobby deals its host and each newcomer into the smaller team', async () => {
  const { lobby } = await makeLobby(a, { mode: 'team_duel' });
  await joinAll(lobby.code, [b, c]);
  expect(teams(await stateOf(a, lobby.id))).toEqual([1, 2, 1]);
  await leave(b, lobby.id);
  expect(teams(await join(b, lobby.code))).toEqual([1, 1, 2]);
});

test('the 21st lobby in a day fails with rate_limited', async () => {
  for (let i = 0; i < 20; i += 1) await makeLobby(a);
  expect(await rpcError(a, 'create_lobby', CREATE)).toBe('rate_limited');
  await admin.query(
    `update app.lobbies set created_at = now() - interval '25 hours' where host_id = $1`,
    [a],
  );
  expect((await makeLobby(a)).lobby.status).toBe('open');
});

test('only the lobbies a player made count towards the limit, whoever hosts them now', async () => {
  for (let i = 0; i < 20; i += 1) {
    const { lobby } = await makeLobby(a);
    await join(b, lobby.code);
  }
  expect(await rpcError(a, 'create_lobby', CREATE)).toBe('rate_limited');
  expect((await makeLobby(b)).lobby.host_id).toBe(b);
});

// Joining -----------------------------------------------------------------------------------------

test('join_lobby is case-insensitive, lists members in join order and bumps the version', async () => {
  const { lobby } = await makeLobby(a);
  await join(b, lobby.code.toLowerCase());
  const s = await join(c, lobby.code);
  expect(ids(s)).toEqual([a, b, c]);
  expect(s.members.map((m) => m.is_host)).toEqual([true, false, false]);
  expect(s.members.map((m) => m.is_me)).toEqual([false, false, true]);
  expect(s.lobby.version).toBe(3);
});

test('join_lobby again returns the same state without a second membership or a version bump', async () => {
  const { lobby } = await makeLobby(a);
  const first = await join(b, lobby.code);
  const again = await join(b, lobby.code);
  expect({ ...again, server_now: null }).toEqual({ ...first, server_now: null });
  expect(await broadcasts(lobby.id)).toHaveLength(2); // the create and the first join
});

test('join_lobby lets a newcomer in while a match runs', async () => {
  const { lobby } = await makeLobby(a);
  await setStatus(lobby.id, 'in_match');
  expect(ids(await join(b, lobby.code))).toEqual([a, b]);
});

test('join_lobby refuses an unknown code, a closed lobby and an eleventh player', async () => {
  expect(await rpcError(b, 'join_lobby', { p_code: 'IO01IO' })).toBe('unknown_lobby');
  const closed = (await makeLobby(a)).lobby;
  await leave(a, closed.id);
  expect(await rpcError(b, 'join_lobby', { p_code: closed.code })).toBe('unknown_lobby');

  const { lobby } = await makeLobby(a);
  const others = await Promise.all(Array.from({ length: 9 }, newUser));
  await joinAll(lobby.code, others);
  expect(await rpcError(b, 'join_lobby', { p_code: lobby.code })).toBe('lobby_full');
  expect((await stateOf(a, lobby.id)).members).toHaveLength(10);
});

test('two players who race for the last place do not both get it', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, await Promise.all(Array.from({ length: 8 }, newUser)));
  const results = await overlap(LOBBY_LOCK, [[lobby.id]], [
    () => join(b, lobby.code),
    () => join(c, lobby.code),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((await stateOf(a, lobby.id)).members).toHaveLength(10);
});

test('joining or creating a second lobby leaves the first', async () => {
  const first = (await makeLobby(a)).lobby;
  await join(b, first.code);
  const second = (await makeLobby(c)).lobby;

  await join(a, second.code); // the host of the first moves over
  expect(await stateOf(b, first.id)).toMatchObject({
    lobby: { host_id: b, version: 3 },
    members: [{ player_id: b, is_host: true }],
  });
  expect(await broadcasts(first.id)).toHaveLength(3);

  const third = await makeLobby(a);
  expect(ids(third)).toEqual([a]);
  expect(ids(await stateOf(c, second.id))).toEqual([c]);
});

test('two players who swap lobbies at the same time both get there', async () => {
  const [d, e] = [await newUser(), await newUser()];
  const first = (await makeLobby(a)).lobby;
  const second = (await makeLobby(b)).lobby;
  await join(d, first.code);
  await join(e, second.code);
  const results = await overlap(LOBBY_LOCK, [[first.id, second.id]], [
    () => join(d, second.code),
    () => join(e, first.code),
  ]);
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  expect(ids(await stateOf(a, first.id))).toEqual([a, e]);
  expect(ids(await stateOf(b, second.id))).toEqual([b, d]);
});

test('a player who joins two lobbies at once ends up in one of them', async () => {
  const first = (await makeLobby(a)).lobby;
  const second = (await makeLobby(b)).lobby;
  await Promise.all([join(c, first.code), join(c, second.code)]);
  const members = [
    ...(await stateOf(a, first.id)).members,
    ...(await stateOf(b, second.id)).members,
  ];
  expect(members.filter((m) => m.player_id === c)).toHaveLength(1);
});

// Leaving -----------------------------------------------------------------------------------------

test('when the host leaves, the longest-present member becomes host; the last one out closes the lobby', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b, c]);
  expect(await leave(a, lobby.id)).toBe(true);
  const s = await stateOf(b, lobby.id);
  expect(s.lobby).toMatchObject({ host_id: b, status: 'open', version: 4 });
  expect(s.members.map((m) => [m.player_id, m.is_host])).toEqual([
    [b, true],
    [c, false],
  ]);

  await leave(c, lobby.id); // not the host, so the host stays
  expect((await stateOf(b, lobby.id)).lobby.host_id).toBe(b);
  await leave(b, lobby.id);
  expect(await lobbyRow(lobby.id)).toMatchObject({ status: 'closed', version: 6 });
});

test('leave_lobby refuses a non-member', async () => {
  const { lobby } = await makeLobby(a);
  expect(await rpcError(b, 'leave_lobby', { p_lobby_id: lobby.id })).toBe('not_in_lobby');
});

test('a deleted account leaves its lobby cleanly (host passes on)', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b, c]);
  await deleteAccounts([a, b]);
  const s = await stateOf(c, lobby.id);
  expect(s.lobby).toMatchObject({ host_id: c, status: 'open' });
  expect(s.members).toEqual([expect.objectContaining({ player_id: c, is_host: true })]);
  expect((await broadcasts(lobby.id)).at(-1)).toMatchObject({
    event: 'changed',
    payload: { version: s.lobby.version },
  });

  await admin.query('delete from auth.users where id = $1', [c]);
  expect(await lobbyRow(lobby.id)).toMatchObject({ status: 'closed' });
});

test('two accounts that each host the lobby the other made can be deleted together', async () => {
  const d = await newUser();
  const first = (await makeLobby(a)).lobby;
  const second = (await makeLobby(b)).lobby;
  await join(c, first.code);
  await join(d, second.code);
  await join(a, second.code);
  await join(b, first.code);
  for (const [uid, lobby] of [[c, first], [d, second]] as const) {
    await leave(uid, lobby.id); // passes the lobby on to a or b
    await join(uid, lobby.code);
  }
  // Whichever goes first, the other then hands on a lobby whose maker is gone.
  await deleteAccounts([a, b]);
  expect(await stateOf(c, first.id)).toMatchObject({
    lobby: { host_id: c },
    members: [{ player_id: c }],
  });
  expect(await stateOf(d, second.id)).toMatchObject({
    lobby: { host_id: d },
    members: [{ player_id: d }],
  });
});

// Changing a lobby --------------------------------------------------------------------------------

test('update_lobby is host-only and changes mode, map and settings', async () => {
  const { lobby } = await makeLobby(a);
  await join(b, lobby.code);
  expect(await rpcError(b, 'update_lobby', updateArgs(lobby.id))).toBe('not_host');
  expect(await rpcError(c, 'update_lobby', updateArgs(lobby.id))).toBe('not_in_lobby');

  const settings = { movement: 'nmpz', time_limit_s: 30, rounds: 3 };
  const s = await update(a, lobby.id, { p_mode: 'duel', p_map_slug: 'south', p_settings: settings });
  expect(s.lobby).toMatchObject({ mode: 'duel', map: { slug: 'south' }, settings, version: 3 });
  expect((await stateOf(b, lobby.id)).lobby).toEqual(s.lobby);
});

test('update_lobby refuses what create_lobby refuses, and any change while a match runs', async () => {
  const { lobby } = await makeLobby(a);
  const errorFor = (changes: Record<string, unknown>) =>
    rpcError(a, 'update_lobby', updateArgs(lobby.id, changes));
  expect(await errorFor({ p_mode: 'chess' })).toBe('invalid_settings');
  expect(await errorFor({ p_settings: { ...S90, time_limit_s: null } })).toBe('invalid_settings');
  expect(await errorFor({ p_map_slug: 'nowhere' })).toBe('unknown_map');
  expect(await errorFor({ p_map_slug: 'waiheke' })).toBe('no_locations');
  await setStatus(lobby.id, 'in_match');
  expect(await errorFor({})).toBe('match_running');
});

test('changing to team_duel deals teams 1,2,1,2 by join order; changing away clears them', async () => {
  const d = await newUser();
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b, c, d]);
  expect(teams(await update(a, lobby.id, { p_mode: 'team_duel' }))).toEqual([1, 2, 1, 2]);

  // Only a change of mode deals again.
  await rpc(a, 'set_team', setTeam(lobby.id, 2));
  const moved = await update(a, lobby.id, { p_mode: 'team_duel', p_map_slug: 'south' });
  expect(teams(moved)).toEqual([2, 2, 1, 2]);

  expect(teams(await update(a, lobby.id, { p_mode: 'classic' }))).toEqual([null, null, null, null]);
});

test('set_team works only in a team_duel lobby and only for 1 or 2', async () => {
  const { lobby } = await makeLobby(a);
  await join(b, lobby.code);
  expect(await rpcError(b, 'set_team', setTeam(lobby.id, 1))).toBe('bad_teams');
  await update(a, lobby.id, { p_mode: 'team_duel' });
  expect(teams(await rpc<State>(b, 'set_team', setTeam(lobby.id, 1)))).toEqual([1, 1]);
  for (const team of [0, 3, null])
    expect(await rpcError(b, 'set_team', setTeam(lobby.id, team))).toBe('bad_teams');
  expect(await rpcError(c, 'set_team', setTeam(lobby.id, 1))).toBe('not_in_lobby');
  await setStatus(lobby.id, 'in_match');
  expect(await rpcError(b, 'set_team', setTeam(lobby.id, 2))).toBe('match_running');
});

test('set_ready flips only the caller’s flag', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b, c]);
  const ready = async (p_ready: boolean) =>
    (await rpc<State>(b, 'set_ready', { p_lobby_id: lobby.id, p_ready })).members.map(
      (m) => m.ready,
    );
  expect(await ready(true)).toEqual([false, true, false]);
  expect(await ready(false)).toEqual([false, false, false]);
});

// A host who is away ------------------------------------------------------------------------------

const claim = (uid: string, lobbyId: string) =>
  rpc<State>(uid, 'claim_host', { p_lobby_id: lobbyId });

test('a member takes over from a host who has not been heard from for 90 s, and not before', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b, c]);
  await unseenFor(85, [a]);
  expect((await stateOf(b, lobby.id)).lobby.host_away).toBe(false);
  expect(await rpcError(b, 'claim_host', { p_lobby_id: lobby.id })).toBe('not_host');

  await unseenFor(95, [a]);
  const before = await stateOf(b, lobby.id);
  expect(before.lobby).toMatchObject({ host_id: a, host_away: true });
  const claimed = await claim(b, lobby.id);
  expect(claimed.lobby).toMatchObject({
    host_id: b,
    host_away: false,
    version: before.lobby.version + 1,
  });
  expect((await broadcasts(lobby.id)).at(-1)).toMatchObject({
    event: 'changed',
    payload: { version: claimed.lobby.version },
  });
  // The new host is there, so nobody else can take the place, not even the old one.
  expect(await rpcError(c, 'claim_host', { p_lobby_id: lobby.id })).toBe('not_host');
  expect(await rpcError(a, 'claim_host', { p_lobby_id: lobby.id })).toBe('not_host');
});

test('asking for the state shows that the host is there, and makes no version', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b]);
  await unseenFor(95, [a]);
  const { version } = (await stateOf(b, lobby.id)).lobby;
  expect((await stateOf(a, lobby.id)).lobby).toMatchObject({ host_away: false, version });
  expect(await rpcError(b, 'claim_host', { p_lobby_id: lobby.id })).toBe('not_host');
});

test('claim_host changes nothing for the host, and is for members only', async () => {
  const { lobby } = await makeLobby(a);
  const before = await broadcasts(lobby.id);
  expect((await claim(a, lobby.id)).lobby).toEqual((await stateOf(a, lobby.id)).lobby);
  expect(await broadcasts(lobby.id)).toEqual(before);
  await unseenFor(95, [a]);
  expect(await rpcError(b, 'claim_host', { p_lobby_id: lobby.id })).toBe('not_in_lobby');
});

// Who may look ------------------------------------------------------------------------------------

test('get_lobby_state refuses a non-member', async () => {
  const { lobby } = await makeLobby(a);
  expect(await rpcError(b, 'get_lobby_state', { p_lobby_id: lobby.id })).toBe('not_in_lobby');
  await join(b, lobby.code);
  expect(ids(await stateOf(b, lobby.id))).toEqual([a, b]);
  await leave(b, lobby.id);
  expect(await rpcError(b, 'get_lobby_state', { p_lobby_id: lobby.id })).toBe('not_in_lobby');
});

test('every lobby function refuses anon, and no lobby table is readable', async () => {
  const { lobby } = await makeLobby(a);
  const calls: [string, Record<string, unknown>][] = [
    ['create_lobby', CREATE],
    ['join_lobby', { p_code: lobby.code }],
    ['leave_lobby', { p_lobby_id: lobby.id }],
    ['update_lobby', updateArgs(lobby.id)],
    ['set_ready', { p_lobby_id: lobby.id, p_ready: true }],
    ['set_team', setTeam(lobby.id, 1)],
    ['claim_host', { p_lobby_id: lobby.id }],
    ['get_lobby_state', { p_lobby_id: lobby.id }],
    ['send_reaction', { p_lobby_id: lobby.id, p_kind: 'wave' }],
  ];
  for (const [fn, args] of calls)
    expect(await rpcError(null, fn, args), fn).toMatch(/permission denied/);
  for (const table of ['app.lobbies', 'app.lobby_players']) {
    const sql = `select * from ${table}`;
    await expect(asUser(a, (client) => client.query(sql))).rejects.toThrow(/permission denied/);
    await expect(asAnon((client) => client.query(sql))).rejects.toThrow(/permission denied/);
  }
});
