import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import {
  addFriends,
  askFriend,
  befriend,
  makeAdmin,
  nicknameOf,
  resetPool,
  seedPool,
} from './fixtures';
import { admin, closePools, newUser, overlap, rpc, rpcError } from './helpers';
import { joinAll, makeLobby, pairUp } from './party';

type Asker = { player_id: string; nickname: string; level: number; asked_at: string };
type Friends = {
  friends: {
    player_id: string;
    nickname: string;
    level: number;
    rating: number;
    division: string;
  }[];
  incoming: Asker[];
  outgoing: Omit<Asker, 'level'>[];
};
type Inbox = {
  requests: number;
  invites: {
    code: string;
    from: { player_id: string; nickname: string };
    mode: string;
    map_name: string;
    sent_at: string;
  }[];
};

const PROFILES_LOCK = 'select from app.profiles where id = any ($1) order by id for no key update';
const NOBODY = { friends: [], incoming: [], outgoing: [] };

let a: string;
let b: string;
let c: string;

beforeAll(async () => {
  await resetPool();
  await seedPool(await makeAdmin());
});
beforeEach(async () => {
  [a, b, c] = [await newUser(), await newUser(), await newUser()];
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const ask = (uid: string, other: string) => askFriend<Friends>(uid, other);
const answerArgs = (other: string, accept: boolean) => ({ p_player_id: other, p_accept: accept });
const answer = (uid: string, other: string, accept: boolean) =>
  rpc<Friends>(uid, 'friend_answer', answerArgs(other, accept));
const remove = (uid: string, other: string) =>
  rpc<Friends>(uid, 'friend_remove', { p_player_id: other });
const friendsOf = (uid: string) => rpc<Friends>(uid, 'get_friends');
const invite = (uid: string, other: string) =>
  rpc<boolean>(uid, 'friend_invite', { p_player_id: other });
const inviteError = (uid: string, other: string | null) =>
  rpcError(uid, 'friend_invite', { p_player_id: other });
const inboxOf = (uid: string) => rpc<Inbox>(uid, 'get_inbox');
const dismiss = (uid: string, code: string | null) =>
  rpc<Inbox>(uid, 'dismiss_invite', { p_code: code });
const askError = async (uid: string, other: string) =>
  rpcError(uid, 'friend_request', { p_nickname: await nicknameOf(other) });
const friendshipOf = async (uid: string, other: string) =>
  (await rpc<{ friendship: string | null }>(uid, 'get_profile', { p_id: other })).friendship;

/** Who is in each of a player's three lists. */
function ids({ friends, incoming, outgoing }: Friends) {
  const idsIn = (list: { player_id: string }[]) => list.map((row) => row.player_id);
  return { friends: idsIn(friends), incoming: idsIn(incoming), outgoing: idsIn(outgoing) };
}
const codes = (inbox: Inbox) => inbox.invites.map(({ code }) => code);

/** The events broadcast on a player's own topic, oldest first: private, and with nothing in them. */
async function toldTo(uid: string): Promise<string[]> {
  const { rows } = await admin.query<{
    event: string;
    payload: Record<string, unknown>;
    private: boolean;
  }>(
    `select event, payload, private from realtime.messages
     where topic = 'player:' || $1 and extension = 'broadcast'
     order by inserted_at`,
    [uid],
  );
  for (const row of rows) {
    expect(row.private).toBe(true);
    expect(Object.keys(row.payload)).toEqual(['id']); // Realtime's own
  }
  return rows.map((row) => row.event);
}

/** Make what a player has sent this much older: their requests' count, and their invitations. */
async function age(uid: string, by: string): Promise<void> {
  await admin.query(
    'update app.friend_asks set asked_at = asked_at - $2::interval where player_id = $1',
    [uid, by],
  );
  await admin.query(
    'update app.lobby_invites set sent_at = sent_at - $2::interval where from_id = $1',
    [uid, by],
  );
}

// Requests ----------------------------------------------------------------------------------------

test('a request by nickname in any case shows for both and tells the person asked', async () => {
  await rpc(b, 'set_nickname', { p_nickname: `Pūkeko ${b.slice(0, 8)}` });
  await admin.query('update app.profiles set xp = 200 where id = $1', [a]);
  const [mine, theirs] = [await nicknameOf(a), await nicknameOf(b)];
  const typed = theirs.toUpperCase().normalize('NFD'); // macrons as separate marks
  const sent = await rpc<Friends>(a, 'friend_request', { p_nickname: typed });
  const asked_at = expect.stringMatching(/^\d{4}-\d\d-\d\dT/);
  expect(sent).toEqual({
    ...NOBODY,
    outgoing: [{ player_id: b, nickname: theirs, asked_at }],
  });
  expect(await friendsOf(a)).toEqual(sent);
  expect(await friendsOf(b)).toEqual({
    ...NOBODY,
    incoming: [{ player_id: a, nickname: mine, level: 3, asked_at }],
  });
  expect(await inboxOf(b)).toEqual({ requests: 1, invites: [] });
  expect(await toldTo(b)).toEqual(['inbox']);
  expect(await toldTo(a)).toEqual([]);
});

test.each([
  ['a name nobody has', 'unknown_player'],
  ['your own name', 'unknown_player'],
  ['null', 'unknown_player'],
])('asking %s fails with %s', async (who, code) => {
  const p_nickname =
    who === 'null' ? null : who === 'your own name' ? await nicknameOf(a) : 'Nobody At All';
  expect(await rpcError(a, 'friend_request', { p_nickname })).toBe(code);
  expect(await friendsOf(a)).toEqual(NOBODY);
});

test('asking twice changes nothing and tells nobody again', async () => {
  const first = await ask(a, b);
  expect(await ask(a, b)).toEqual(first);
  expect(await toldTo(b)).toEqual(['inbox']);

  await answer(b, a, true);
  const friends = await friendsOf(a);
  expect(await ask(a, b)).toEqual(friends);
  expect(await ask(b, a)).toEqual(await friendsOf(b));
  expect(await toldTo(b)).toEqual(['inbox']);
});

test('accepting makes them friends of each other and tells the sender', async () => {
  await admin.query('update app.profiles set xp = 50, rating = 1120 where id = $1', [a]);
  await ask(a, b);
  const accepted = await answer(b, a, true);
  expect(accepted).toEqual({
    ...NOBODY,
    friends: [
      { player_id: a, nickname: await nicknameOf(a), level: 2, rating: 1120, division: 'gold' },
    ],
  });
  expect(await friendsOf(b)).toEqual(accepted);
  expect(ids(await friendsOf(a))).toEqual({ friends: [b], incoming: [], outgoing: [] });
  expect(await toldTo(a)).toEqual(['inbox']);
  expect(await toldTo(b)).toEqual(['inbox']); // from the request
  expect(await inboxOf(b)).toMatchObject({ requests: 0 });
});

test('two who ask each other are friends at once, also when both ask in the same instant', async () => {
  await ask(a, b);
  expect(ids(await ask(b, a))).toEqual({ friends: [a], incoming: [], outgoing: [] });
  expect(ids(await friendsOf(a))).toEqual({ friends: [b], incoming: [], outgoing: [] });
  expect(await toldTo(a)).toEqual(['inbox']);

  const [x, y] = [await newUser(), await newUser()];
  const [nameX, nameY] = [await nicknameOf(x), await nicknameOf(y)];
  const asked = await overlap(
    PROFILES_LOCK,
    [[x, y]],
    [
      () => rpc(x, 'friend_request', { p_nickname: nameY }),
      () => rpc(y, 'friend_request', { p_nickname: nameX }),
    ],
  );
  expect(asked.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  expect(ids(await friendsOf(x))).toEqual({ friends: [y], incoming: [], outgoing: [] });
  expect(ids(await friendsOf(y))).toEqual({ friends: [x], incoming: [], outgoing: [] });
});

// Declining and removing --------------------------------------------------------------------------

test('a declined sender still sees the request as waiting, and asking again reaches nobody', async () => {
  const sent = await ask(a, b);
  expect(await answer(b, a, false)).toEqual(NOBODY);
  expect(await friendsOf(a)).toEqual(sent);
  expect(await friendshipOf(a, b)).toBe('asked');
  expect(await toldTo(a)).toEqual([]);

  expect(await ask(a, b)).toEqual(sent);
  expect(await friendsOf(b)).toEqual(NOBODY);
  expect(await friendshipOf(b, a)).toBe('none');
  expect(await inboxOf(b)).toMatchObject({ requests: 0 });
  expect(await toldTo(b)).toEqual(['inbox']); // from the first request
  expect(await rpcError(b, 'friend_answer', answerArgs(a, true))).toBe('unknown_player');
});

test('the one who declined can ask later, and that works', async () => {
  await ask(a, b);
  await answer(b, a, false);
  // To the sender their own request still waits, so now each has asked the other.
  expect(ids(await ask(b, a))).toEqual({ friends: [a], incoming: [], outgoing: [] });
  expect(ids(await friendsOf(a))).toEqual({ friends: [b], incoming: [], outgoing: [] });
  expect(await toldTo(a)).toEqual(['inbox']);

  // A sender who has taken theirs back is asked instead.
  await ask(a, c);
  await answer(c, a, false);
  await remove(a, c);
  expect(ids(await ask(c, a))).toEqual({ friends: [], incoming: [], outgoing: [a] });
  expect(ids(await friendsOf(a))).toEqual({ friends: [b], incoming: [c], outgoing: [] });
  expect(await toldTo(a)).toEqual(['inbox', 'inbox']);
  expect(ids(await answer(a, c, true)).friends.sort()).toEqual([b, c].sort());
});

test('removing a friend removes both sides; either may ask again', async () => {
  await befriend(a, b);
  expect(await remove(b, a)).toEqual(NOBODY); // either of them may
  expect(await friendsOf(a)).toEqual(NOBODY);
  expect(await toldTo(a)).toEqual(['inbox']); // from the acceptance: a removal tells nobody
  expect(await toldTo(b)).toEqual(['inbox']);
  expect(await remove(b, a)).toEqual(NOBODY); // again changes nothing

  await ask(b, a);
  expect(ids(await answer(a, b, true)).friends).toEqual([b]);
  await remove(b, a);
  await ask(a, b);
  expect(ids(await friendsOf(b)).incoming).toEqual([a]);
});

test('a waiting request is removed by its sender only', async () => {
  await ask(a, b);
  expect(ids(await remove(b, a)).incoming).toEqual([a]);
  expect(await remove(a, b)).toEqual(NOBODY);
  expect(await friendsOf(b)).toEqual(NOBODY);
  expect(await rpcError(b, 'friend_answer', answerArgs(a, true))).toBe('unknown_player');
  await ask(a, b);
  expect(await toldTo(b)).toEqual(['inbox', 'inbox']); // nobody declined, so this reaches them
});

test('removing a declined request of one’s own does not make asking again reach them', async () => {
  await ask(a, b);
  await answer(b, a, false);
  expect(await remove(a, b)).toEqual(NOBODY);
  expect(await friendsOf(a)).toEqual(NOBODY);
  expect(await friendshipOf(a, b)).toBe('none');

  expect(ids(await ask(a, b)).outgoing).toEqual([b]); // as if it were new
  expect(await friendshipOf(a, b)).toBe('asked');
  expect(await friendsOf(b)).toEqual(NOBODY);
  expect(await toldTo(b)).toEqual(['inbox']); // from the first request
});

test('answering a request that is not there fails with unknown_player', async () => {
  for (const accept of [true, false])
    expect(await rpcError(a, 'friend_answer', answerArgs(b, accept))).toBe('unknown_player');
  expect(await rpcError(a, 'friend_answer', { p_player_id: null, p_accept: true })).toBe(
    'unknown_player',
  );
  await ask(a, b);
  expect(await rpcError(a, 'friend_answer', answerArgs(b, true))).toBe('unknown_player'); // own
  await answer(b, a, true);
  expect(await rpcError(b, 'friend_answer', answerArgs(a, false))).toBe('unknown_player');
});

// Limits ------------------------------------------------------------------------------------------

test('the 21st request in a day fails with rate_limited, also after removing the others', async () => {
  const others: string[] = [];
  for (let i = 0; i < 20; i += 1) others.push(await newUser());
  for (const other of others) await ask(a, other);
  expect(await askError(a, b)).toBe('rate_limited');
  for (const other of others) await remove(a, other);
  expect(await friendsOf(a)).toEqual(NOBODY);
  expect(await askError(a, b)).toBe('rate_limited');
  expect(await toldTo(b)).toEqual([]);

  // Accepting is not asking, and nor is asking somebody who has asked already.
  await ask(b, a);
  expect(ids(await ask(a, b)).friends).toEqual([b]);

  await age(a, '24 hours');
  expect(ids(await ask(a, c)).outgoing).toEqual([c]);
  const { rows } = await admin.query('select from app.friend_asks where player_id = $1', [a]);
  expect(rows).toHaveLength(1); // the old ones are gone
});

test('requests at the same time cannot pass the limit together', async () => {
  await ask(a, b);
  await admin.query(
    'insert into app.friend_asks (player_id) select $1 from generate_series(1, 18)',
    [a],
  );
  const others = [await newUser(), await newUser(), await newUser()];
  const names = await Promise.all(others.map(nicknameOf));
  const asked = await overlap(
    PROFILES_LOCK,
    [[a, ...others]],
    names.map((name) => () => rpc(a, 'friend_request', { p_nickname: name })),
  );
  expect(asked.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected', 'rejected']);
});

test('with 100 friends, asking and accepting fail with too_many_friends', async () => {
  await ask(a, b); // it still waits when a is full
  await ask(c, a);
  await addFriends(a, 100);
  expect(await askError(a, await newUser())).toBe('too_many_friends');
  expect(await rpcError(a, 'friend_answer', answerArgs(c, true))).toBe('too_many_friends');
  expect(await askError(a, c)).toBe('too_many_friends');
  expect(await rpcError(b, 'friend_answer', answerArgs(a, true))).toBe('too_many_friends');
  expect(ids(await answer(a, c, false)).incoming).toEqual([]);

  const list = await friendsOf(a);
  expect(list.friends).toHaveLength(100);
  await remove(a, list.friends[0].player_id);
  expect(ids(await answer(b, a, true)).friends).toEqual([a]);
});

test('accepting two requests at the same time cannot pass the limit', async () => {
  await ask(b, a);
  await ask(c, a);
  await addFriends(a, 99);
  const answers = await overlap(
    PROFILES_LOCK,
    [[a, b, c]],
    [() => answer(a, b, true), () => answer(a, c, true)],
  );
  expect(answers.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((await friendsOf(a)).friends).toHaveLength(100);
});

// Invitations -------------------------------------------------------------------------------------

test('an invitation reaches the friend’s inbox with the code, the mode and the map, and tells them', async () => {
  await befriend(a, b);
  const { lobby } = await makeLobby(a, { mode: 'survival', map: 'north-shore' });
  const before = await toldTo(b);
  expect(await invite(a, b)).toBe(true);
  expect(await inboxOf(b)).toEqual({
    requests: 0,
    invites: [
      {
        code: lobby.code,
        from: { player_id: a, nickname: await nicknameOf(a) },
        mode: 'survival',
        map_name: 'North Shore',
        sent_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      },
    ],
  });
  expect(await toldTo(b)).toEqual([...before, 'inbox']);
  expect(await inboxOf(a)).toEqual({ requests: 0, invites: [] });
});

test.each([
  ['somebody who is not a friend', 'unknown_player'],
  ['from outside a party', 'not_in_lobby'],
  ['from a ranked match', 'not_allowed'],
  ['to a full party', 'lobby_full'],
  ['the same friend again within 30 s', 'rate_limited'],
])('inviting %s fails with %s', async (how, code) => {
  if (how === 'somebody who is not a friend') {
    await makeLobby(a);
    await ask(a, b); // asked is not a friend yet
    expect(await inviteError(a, null)).toBe(code);
  } else await befriend(a, b);
  if (how === 'from a ranked match') await pairUp(a, c);
  if (how === 'to a full party') {
    const { lobby } = await makeLobby(a);
    const others: string[] = [];
    for (let i = 0; i < 9; i += 1) others.push(await newUser());
    await joinAll(lobby.code, others);
  }
  if (how === 'the same friend again within 30 s') {
    await makeLobby(a);
    await invite(a, b);
    await age(a, '25 seconds');
  }
  const before = await toldTo(b);
  expect(await inviteError(a, b)).toBe(code);
  expect(await toldTo(b)).toEqual(before);
});

test('after 30 s the friend can be invited again, which replaces the first invitation', async () => {
  await befriend(a, b);
  const { lobby } = await makeLobby(a);
  await invite(a, b);
  const [first] = (await inboxOf(b)).invites;
  await age(a, '30 seconds');
  await invite(a, b);
  const { invites } = await inboxOf(b);
  expect(invites).toHaveLength(1);
  expect(invites[0].code).toBe(lobby.code);
  expect(Date.parse(invites[0].sent_at)).toBeGreaterThan(Date.parse(first.sent_at));
});

test('dismissing, moving to another party or a second member does not get round the 30 s', async () => {
  await befriend(a, b);
  await befriend(c, b);
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [c]);
  await invite(a, b);
  expect(await inviteError(c, b)).toBe('rate_limited');
  await dismiss(b, lobby.code);
  expect(await inviteError(a, b)).toBe('rate_limited');
  await makeLobby(a);
  expect(await inviteError(a, b)).toBe('rate_limited');
});

test('two invitations to a friend in the same instant reach them once', async () => {
  await befriend(a, b);
  await befriend(c, b);
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [c]);
  const before = await toldTo(b);
  const invited = await overlap(
    'select from app.lobbies where id = $1 for update',
    [lobby.id],
    [() => invite(a, b), () => invite(c, b)],
  );
  expect(invited.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(codes(await inboxOf(b))).toEqual([lobby.code]);
  expect(await toldTo(b)).toEqual([...before, 'inbox']);
});

test('inviting a friend who is in the party already changes nothing', async () => {
  await befriend(a, b);
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [b]);
  const before = await toldTo(b);
  expect(await invite(a, b)).toBe(true);
  expect(await inboxOf(b)).toMatchObject({ invites: [] });
  expect(await toldTo(b)).toEqual(before);
});

test('an invitation goes after 10 minutes, when the party closes, when the sender leaves, and when the friend joins', async () => {
  await befriend(a, b);
  await befriend(c, b);
  const { lobby } = await makeLobby(a);
  const leave = (uid: string) => rpc(uid, 'leave_lobby', { p_lobby_id: lobby.id });

  await invite(a, b);
  await age(a, '9 minutes 50 seconds');
  expect(codes(await inboxOf(b))).toEqual([lobby.code]);
  await age(a, '10 seconds');
  expect(codes(await inboxOf(b))).toEqual([]);

  // The sender leaves while the party goes on, and coming back does not bring it back.
  await joinAll(lobby.code, [c]);
  await invite(a, b);
  expect(codes(await inboxOf(b))).toEqual([lobby.code]);
  await leave(a);
  expect(codes(await inboxOf(b))).toEqual([]);
  await joinAll(lobby.code, [a]);
  expect(codes(await inboxOf(b))).toEqual([]);

  // The friend joins, and leaving again does not bring it back.
  await age(a, '30 seconds');
  await invite(c, b);
  await joinAll(lobby.code, [b]);
  expect(codes(await inboxOf(b))).toEqual([]);
  await leave(b);
  expect(codes(await inboxOf(b))).toEqual([]);

  // The last one out closes the party.
  await leave(a);
  await age(c, '30 seconds');
  await invite(c, b);
  expect(codes(await inboxOf(b))).toEqual([lobby.code]);
  await leave(c);
  expect(codes(await inboxOf(b))).toEqual([]);
});

test('the friend is told when an invitation ends because its sender left, and only then', async () => {
  await befriend(a, b);
  await befriend(a, c);
  const { lobby } = await makeLobby(a);
  const leave = (uid: string) => rpc(uid, 'leave_lobby', { p_lobby_id: lobby.id });
  await invite(a, b);
  await invite(a, c);
  await dismiss(c, lobby.code);
  const [beforeB, beforeC] = [await toldTo(b), await toldTo(c)];

  await leave(a);

  expect(codes(await inboxOf(b))).toEqual([]);
  expect(await toldTo(b)).toEqual([...beforeB, 'inbox']);
  expect(await toldTo(c)).toEqual(beforeC); // put away already
});

test('dismiss_invite removes one invitation and returns the rest', async () => {
  await befriend(a, b);
  await befriend(c, b);
  const [first, second] = [(await makeLobby(a)).lobby, (await makeLobby(c)).lobby];
  await invite(a, b);
  await invite(c, b);
  expect(codes(await inboxOf(b))).toEqual([second.code, first.code]); // newest first
  expect(codes(await dismiss(b, 'NOSUCH'))).toEqual([second.code, first.code]);
  expect(codes(await dismiss(b, null))).toEqual([second.code, first.code]);
  await dismiss(a, first.code); // not theirs
  const rest = await dismiss(b, second.code.toLowerCase());
  expect(codes(rest)).toEqual([first.code]);
  expect(await inboxOf(b)).toEqual(rest);
});

// Profiles ----------------------------------------------------------------------------------------

test('get_profile of a friend says friend, of somebody asked says asked, of an asker says asked_me', async () => {
  await befriend(a, b);
  await ask(a, c);
  expect(await friendshipOf(a, b)).toBe('friend');
  expect(await friendshipOf(b, a)).toBe('friend');
  expect(await friendshipOf(a, c)).toBe('asked');
  expect(await friendshipOf(c, a)).toBe('asked_me');
  expect(await friendshipOf(b, c)).toBe('none');
  expect(await friendshipOf(a, a)).toBeNull();
});

test('only I see is_guest, my friend count and my waiting requests', async () => {
  await befriend(a, b);
  await befriend(c, a);
  await ask(await newUser(), a);
  const declined = await newUser();
  await ask(declined, a);
  await answer(a, declined, false);
  expect(await rpc(a, 'get_profile')).toMatchObject({
    is_guest: true,
    friends: 2,
    friend_requests: 1,
  });
  expect(await rpc(b, 'get_profile', { p_id: a })).toMatchObject({
    is_guest: null,
    friends: null,
    friend_requests: null,
  });

  await admin.query('update auth.users set is_anonymous = false where id = $1', [a]);
  expect(await rpc(a, 'get_profile')).toMatchObject({ is_guest: false });
});

test('a player who is purged disappears from every list', async () => {
  const [friend, asker, asked] = [await newUser(), await newUser(), await newUser()];
  await befriend(a, friend);
  await ask(asker, a);
  await ask(a, asked);
  await befriend(b, a);
  await makeLobby(b);
  await invite(b, a);
  await admin.query(`delete from app.lobby_players where player_id = $1`, [b]);
  await admin.query(
    `update app.profiles set last_seen_at = now() - interval '91 days' where id = any ($1)`,
    [[friend, asker, asked, b]],
  );
  await admin.query('select app.purge_idle_guests()');
  expect(await friendsOf(a)).toEqual(NOBODY);
  expect(await inboxOf(a)).toEqual({ requests: 0, invites: [] });
  expect(await rpc(a, 'get_profile')).toMatchObject({ friends: 0, friend_requests: 0 });
});

test('an invitation goes with the account of its sender, who was still in the party', async () => {
  await befriend(a, b);
  const { lobby } = await makeLobby(a);
  await joinAll(lobby.code, [c]);
  await invite(a, b);
  await admin.query('delete from auth.users where id = $1', [a]);
  expect(await inboxOf(b)).toEqual({ requests: 0, invites: [] });
  expect(await friendsOf(b)).toEqual(NOBODY);
});
