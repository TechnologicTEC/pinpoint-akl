import {
  createClient,
  REALTIME_SUBSCRIBE_STATES,
  type RealtimeChannel,
  type SupabaseClient,
} from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, asUser, closePools, newUser, rpc, rpcError } from './helpers';
import {
  broadcasts,
  clearBroadcasts,
  joinAll,
  makeLobby,
  pairUp,
  S90,
  type State,
} from './party';

const CHANGED_MS = 5_000; // the longest a broadcast may take to arrive
const QUIET_MS = 1_000; // long enough that a broadcast would have arrived
const SETTLED_MS = 2_000; // longer than Realtime answers for while it is still starting

let a: string;
let b: string;
let clients: SupabaseClient[];

beforeAll(realtimeSettled, 60_000);
beforeAll(async () => {
  await resetPool();
  await seedPool(await makeAdmin());
});
beforeEach(async () => {
  [a, b] = [await newUser(), await newUser()];
  clients = [];
});
afterEach(async () => {
  for (const client of clients) {
    await client.removeAllChannels();
    await client.realtime.disconnect();
  }
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const react = (lobbyId: string, kind: string) => ({ p_lobby_id: lobbyId, p_kind: kind });

const newClient = () =>
  createClient(process.env.API_URL!, process.env.ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** A browser-like client, signed in as a new guest. */
async function signIn(): Promise<{ client: SupabaseClient; uid: string }> {
  const client = newClient();
  clients.push(client);
  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw error;
  await client.realtime.setAuth();
  return { client, uid: data.user!.id };
}

const channelOf = (client: SupabaseClient, lobbyId: string) =>
  client.channel(`lobby:${lobbyId}`, { config: { private: true, broadcast: { ack: true } } });

/** Subscribe, and return the first status that settles it. */
function subscribe(channel: RealtimeChannel): Promise<REALTIME_SUBSCRIBE_STATES> {
  return new Promise((resolve) => channel.subscribe((status) => resolve(status)));
}

/**
 * Wait for a Realtime connection that lasts. After a database reset Realtime first answers for about
 * half a second while it sets up its own tables, then stops and starts again. Being ready once is
 * therefore not enough.
 */
async function realtimeSettled(): Promise<void> {
  const client = newClient();
  for (let settled = false; !settled; ) {
    const channel = client.channel('settled');
    await subscribe(channel);
    await sleep(SETTLED_MS);
    settled = channel.state === 'joined';
    await client.removeChannel(channel);
  }
  await client.realtime.disconnect();
}

// What is broadcast -------------------------------------------------------------------------------

test('each state-changing call broadcasts {version} once on lobby:<id>, privately', async () => {
  const { lobby } = await makeLobby(a);
  const p_lobby_id = lobby.id;
  const steps: [string, () => Promise<unknown>][] = [
    ['create_lobby', async () => undefined], // already done
    ['join_lobby', () => rpc(b, 'join_lobby', { p_code: lobby.code })],
    ['set_ready', () => rpc(b, 'set_ready', { p_lobby_id, p_ready: true })],
    [
      'update_lobby',
      () =>
        rpc(a, 'update_lobby', {
          p_lobby_id,
          p_mode: 'team_duel',
          p_map_slug: 'south',
          p_settings: S90,
        }),
    ],
    ['set_team', () => rpc(b, 'set_team', { p_lobby_id, p_team: 1 })],
    ['leave_lobby by the host', () => rpc(a, 'leave_lobby', { p_lobby_id })],
    ['leave_lobby by the last member', () => rpc(b, 'leave_lobby', { p_lobby_id })],
  ];
  for (const [i, [name, call]] of steps.entries()) {
    await call();
    const sent = await broadcasts(lobby.id);
    expect(sent, name).toHaveLength(i + 1);
    expect(sent[i], name).toEqual({
      event: 'changed',
      payload: expect.objectContaining({ version: i + 1 }),
    });
    expect(Object.keys(sent[i].payload).sort(), name).toEqual(['id', 'version']); // no game state
  }
  const { rows } = await admin.query(
    `select distinct private from realtime.messages where topic = 'lobby:' || $1`,
    [lobby.id],
  );
  expect(rows).toEqual([{ private: true }]);
});

test('a call that fails broadcasts nothing', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b]);
  const before = await broadcasts(lobby.id);
  expect(
    await rpcError(b, 'update_lobby', {
      p_lobby_id: lobby.id,
      p_mode: 'duel',
      p_map_slug: 'central',
      p_settings: S90,
    }),
  ).toBe('not_host');
  expect(await broadcasts(lobby.id)).toEqual(before);
});

test('send_reaction broadcasts {player_id, kind} as event reaction without bumping the version', async () => {
  const { lobby } = await makeLobby(a);
  await clearBroadcasts(lobby.id);
  expect(await rpc(a, 'send_reaction', react(lobby.id, 'wave'))).toBe(true);
  expect(await broadcasts(lobby.id)).toEqual([
    { event: 'reaction', payload: expect.objectContaining({ player_id: a, kind: 'wave' }) },
  ]);
  const s = await rpc<State>(a, 'get_lobby_state', { p_lobby_id: lobby.id });
  expect(s.lobby.version).toBe(1);
});

test('a reaction carries player_id and kind and nothing else', async () => {
  const { lobby } = await makeLobby(a);
  await clearBroadcasts(lobby.id);
  await rpc(a, 'send_reaction', react(lobby.id, 'gg'));
  const [{ payload }] = await broadcasts(lobby.id);
  expect(Object.keys(payload).sort()).toEqual(['id', 'kind', 'player_id']); // id is Realtime's own
});

test('send_reaction refuses an unknown kind, a non-member, and a second reaction within 2 s', async () => {
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b]);
  expect(await rpcError(a, 'send_reaction', react(lobby.id, 'boo'))).toBe('invalid_settings');
  expect(await rpcError(a, 'send_reaction', { p_lobby_id: lobby.id, p_kind: null })).toBe(
    'invalid_settings',
  );
  expect(await rpcError(await newUser(), 'send_reaction', react(lobby.id, 'gg'))).toBe(
    'not_in_lobby',
  );

  await rpc(a, 'send_reaction', react(lobby.id, 'gg'));
  expect(await rpcError(a, 'send_reaction', react(lobby.id, 'wow'))).toBe('rate_limited');
  await rpc(b, 'send_reaction', react(lobby.id, 'ha')); // the limit is each player's own
  await admin.query(
    `update app.lobby_players set last_reaction_at = now() - interval '2 seconds'
     where player_id = $1`,
    [a],
  );
  await rpc(a, 'send_reaction', react(lobby.id, 'ouch'));
  const reactions = (await broadcasts(lobby.id)).filter((m) => m.event === 'reaction');
  expect(reactions.map((m) => m.payload.kind)).toEqual(['gg', 'ha', 'ouch']);
});

// Who receives it ---------------------------------------------------------------------------------

test('a member receives the broadcast over a private channel; a non-member cannot subscribe', async () => {
  const [member, outsider] = [await signIn(), await signIn()];
  const { lobby } = await makeLobby(a);
  const joined = await member.client.rpc('join_lobby', { p_code: lobby.code });
  expect(joined.error).toBeNull();

  const received: unknown[] = [];
  const channel = channelOf(member.client, lobby.id);
  channel.on('broadcast', { event: 'changed' }, (message) => received.push(message.payload));
  expect(await subscribe(channel)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  expect(await subscribe(channelOf(outsider.client, lobby.id))).toBe(
    REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR,
  );

  await rpc(a, 'set_ready', { p_lobby_id: lobby.id, p_ready: true });
  await expect
    .poll(() => received, { timeout: CHANGED_MS })
    .toEqual([expect.objectContaining({ version: 3 })]);
});

test('a member cannot broadcast on the topic from the client', async () => {
  const [sender, listener] = [await signIn(), await signIn()];
  const { lobby } = await makeLobby(sender.uid);
  await joinAll(lobby.code, [listener.uid]);
  await clearBroadcasts(lobby.id);

  const received: unknown[] = [];
  const listening = channelOf(listener.client, lobby.id);
  listening.on('broadcast', { event: '*' }, (message) => received.push(message.payload));
  expect(await subscribe(listening)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  const sending = channelOf(sender.client, lobby.id);
  expect(await subscribe(sending)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);

  await sending.send({ type: 'broadcast', event: 'changed', payload: { version: 99 } });
  await sleep(QUIET_MS);
  expect(received).toEqual([]);

  // The listener was listening all along.
  await rpc(sender.uid, 'set_ready', { p_lobby_id: lobby.id, p_ready: true });
  await expect
    .poll(() => received, { timeout: CHANGED_MS })
    .toEqual([expect.objectContaining({ version: 3 })]);
});

test('a member can track presence on the topic', async () => {
  const [member, watcher] = [await signIn(), await signIn()];
  const { lobby } = await makeLobby(member.uid);
  await joinAll(lobby.code, [watcher.uid]);

  const watching = channelOf(watcher.client, lobby.id);
  watching.on('presence', { event: 'sync' }, () => undefined); // asks for presence
  expect(await subscribe(watching)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  const channel = channelOf(member.client, lobby.id);
  expect(await subscribe(channel)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  expect(await channel.track({ player_id: member.uid })).toBe('ok');
  await expect
    .poll(() => Object.values(watching.presenceState()).flat(), { timeout: CHANGED_MS })
    .toEqual([expect.objectContaining({ player_id: member.uid })]);
});

test('a signed-in player who is not in the lobby cannot be present in it', async () => {
  const [member, outsider] = [await signIn(), await signIn()];
  const { lobby } = await makeLobby(member.uid);
  const present = channelOf(member.client, lobby.id);
  present.on('presence', { event: 'sync' }, () => undefined); // asks for presence
  expect(await subscribe(present)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  expect(await present.track({ player_id: member.uid })).toBe('ok');

  expect(await subscribe(channelOf(outsider.client, lobby.id))).toBe(
    REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR,
  );
  await sleep(QUIET_MS);
  expect(Object.values(present.presenceState()).flat()).toEqual([
    expect.objectContaining({ player_id: member.uid }),
  ]);

  // Realtime lets a player be present only where they may add a row like this one.
  const bePresent = (uid: string) =>
    asUser(uid, async (c) => {
      const topic = `lobby:${lobby.id}`;
      await c.query(`select set_config('realtime.topic', $1, true)`, [topic]);
      await c.query(
        `insert into realtime.messages (topic, extension, private) values ($1, 'presence', true)`,
        [topic],
      );
    });
  await bePresent(member.uid);
  await expect(bePresent(outsider.uid)).rejects.toThrow(/row-level security/);
});

test('a player can subscribe to their own player topic and to nobody else’s', async () => {
  const [player, other] = [await signIn(), await signIn()];
  const topicOf = (client: SupabaseClient, uid: string) =>
    client.channel(`player:${uid}`, { config: { private: true } });

  const received: string[] = [];
  const own = topicOf(player.client, player.uid);
  own.on('broadcast', { event: '*' }, (message) => received.push(message.event));
  expect(await subscribe(own)).toBe(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  expect(await subscribe(topicOf(other.client, player.uid))).toBe(
    REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR,
  );

  await pairUp(player.uid, other.uid);
  await expect.poll(() => received, { timeout: CHANGED_MS }).toEqual(['ranked']);
});

// Signing in --------------------------------------------------------------------------------------

// The page offers Google sign-in only when this says that it is set up.
test('the Auth settings say whether Google sign-in is on', async () => {
  const response = await fetch(`${process.env.API_URL}/auth/v1/settings`, {
    headers: { apikey: process.env.ANON_KEY! },
  });
  const settings = (await response.json()) as { external: Record<string, unknown> };
  expect(settings.external.google).toBe(false);
});
