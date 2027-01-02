import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { loadSuburbs, makeAdmin, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, overlap, rpc, rpcError } from './helpers';

type Handle = { game_id: string; status: string };

const S = { movement: 'move', time_limit_s: null, rounds: 1 };
const FULL_BYTES = 420 * 1024 * 1024; // the most the database may hold before the site is full

let u: string;

beforeAll(async () => {
  const adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
  await resetPool();
  await seedPool(adminUid);
});
beforeEach(async () => {
  u = await newUser();
});
afterEach(() => setSize(0));
afterAll(async () => {
  await resetPool();
  await closePools();
});

const CLASSIC = { p_map_slug: 'central', p_settings: S };
const STREAK = { p_map_slug: 'central' };
const startGame = (uid: string) => rpc<Handle>(uid, 'start_game', CLASSIC);
const startStreak = (uid: string) => rpc<Handle>(uid, 'start_streak', STREAK);
const challengeArgs = (slug: string) => ({
  p_map_slug: null,
  p_settings: null,
  p_challenge_slug: slug,
});

/** A new challenge link made by `uid`, as its slug. */
const makeChallenge = async (uid: string) =>
  (await rpc<{ slug: string }>(uid, 'create_challenge', CLASSIC)).slug;

/** Record the database as `bytes` large. */
async function setSize(bytes: number): Promise<void> {
  await admin.query('update app.site_state set db_bytes = $1', [bytes]);
}

/** Give `uid` this many games started an hour ago, of every solo mode in turn. */
async function addGames(uid: string, count: number): Promise<void> {
  await admin.query(
    `insert into app.games (player_id, map_id, mode, movement, rounds, created_at)
     select $1, m.id, (array['classic', 'daily', 'challenge', 'streak'])[1 + n % 4], 'move', 5,
            now() - interval '1 hour'
     from app.maps m, generate_series(1, $2::int) as n
     where m.slug = 'central'`,
    [uid, count],
  );
}

async function countGames(uid: string): Promise<number> {
  const { rows } = await admin.query<{ games: number }>(
    'select count(*)::int as games from app.games where player_id = $1',
    [uid],
  );
  return rows[0].games;
}

// The limit on new games --------------------------------------------------------------------------

test('the 301st game in 24 hours fails with rate_limited, in start_game and start_streak alike', async () => {
  const slug = await makeChallenge(await newUser());
  await addGames(u, 299);
  const { game_id } = await rpc<Handle>(u, 'start_game', challengeArgs(slug)); // the 300th
  expect(await rpcError(u, 'start_game', CLASSIC)).toBe('rate_limited');
  expect(await rpcError(u, 'start_streak', STREAK)).toBe('rate_limited');
  const another = challengeArgs(await makeChallenge(await newUser()));
  expect(await rpcError(u, 'start_game', another)).toBe('rate_limited');

  // A challenge already begun goes on, and nobody else is held up.
  expect(await rpc(u, 'start_game', challengeArgs(slug))).toMatchObject({ game_id });
  expect(await startGame(await newUser())).toMatchObject({ status: 'active' });

  await admin.query(
    `update app.games set created_at = now() - interval '25 hours' where player_id = $1`,
    [u],
  );
  expect(await startGame(u)).toMatchObject({ status: 'active' });
  expect(await startStreak(u)).toMatchObject({ status: 'active' });
});

test('starts at the same time cannot pass the limit together', async () => {
  await addGames(u, 299);
  const settled = await overlap(
    'select from app.profiles where id = $1 for no key update',
    [u],
    [() => startGame(u), () => startStreak(u), () => startGame(u)],
  );
  expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
  const refused = settled.flatMap((s) => (s.status === 'rejected' ? [s.reason as Error] : []));
  expect(refused.map((error) => error.message)).toEqual(['rate_limited', 'rate_limited']);
  expect(await countGames(u)).toBe(300);
});

// A full database ---------------------------------------------------------------------------------

test('a full database refuses new games, streaks and challenges with server_full, and lets a game under way finish', async () => {
  const slug = await makeChallenge(await newUser());
  await setSize(FULL_BYTES);
  const { game_id } = await startGame(u); // at the limit, not over it

  await setSize(FULL_BYTES + 1);
  expect(await rpcError(u, 'start_game', CLASSIC)).toBe('server_full');
  expect(await rpcError(u, 'start_streak', STREAK)).toBe('server_full');
  expect(await rpcError(u, 'start_game', challengeArgs(slug))).toBe('server_full');
  expect(await rpcError(u, 'create_challenge', CLASSIC)).toBe('server_full');
  expect(await countGames(u)).toBe(1);

  const guess = { p_game_id: game_id, p_round_no: 1, p_lat: -36.9, p_lng: 174.75 };
  expect(await rpc(u, 'submit_guess', guess)).toMatchObject({ finished: true });
  expect(await rpc(u, 'get_summary', { p_game_id: game_id })).toMatchObject({ game_id });
});

test('check_room stores the size of the database', async () => {
  await admin.query(`update app.site_state set checked_at = now() - interval '1 day'`);
  await admin.query('select app.check_room()');
  const { rows } = await admin.query<{ db_bytes: number; recent: boolean }>(
    `select db_bytes::float8 as db_bytes, checked_at > now() - interval '1 minute' as recent
     from app.site_state`,
  );
  expect(rows).toEqual([{ db_bytes: expect.any(Number), recent: true }]);
  expect(rows[0].db_bytes).toBeGreaterThan(1e6);
});

// The clean-up ------------------------------------------------------------------------------------

test('purge_old_games deletes unfinished classic and streak games over 30 days old, and nothing else', async () => {
  const add = async (mode: string, status: string, days: number): Promise<string> => {
    const { rows } = await admin.query<{ id: string }>(
      `insert into app.games (player_id, map_id, mode, movement, rounds, status, created_at)
       select $1, m.id, $2, 'move', 5, $3, now() - make_interval(days => $4)
       from app.maps m where m.slug = 'central'
       returning id`,
      [u, mode, status, days],
    );
    await admin.query(
      `insert into app.game_rounds (game_id, round_no, location_id, heading)
       select $1, 1, min(l.id), 0 from app.locations l`,
      [rows[0].id],
    );
    return rows[0].id;
  };
  const old = [await add('classic', 'active', 31), await add('streak', 'active', 31)];
  const kept = [
    await add('classic', 'finished', 31),
    await add('streak', 'finished', 31),
    await add('classic', 'active', 29),
    await add('streak', 'active', 29),
    await add('daily', 'active', 31),
    await add('challenge', 'active', 31),
  ];

  const purge = async () =>
    (await admin.query<{ purged: number }>('select app.purge_old_games() as purged')).rows[0].purged;
  expect(await purge()).toBe(2);
  const games = await admin.query<{ id: string }>(
    'select id from app.games where player_id = $1 order by id',
    [u],
  );
  expect(games.rows.map((row) => row.id)).toEqual([...kept].sort());
  const rounds = await admin.query('select from app.game_rounds where game_id = any ($1)', [old]);
  expect(rounds.rowCount).toBe(0);
  expect(await purge()).toBe(0);
});

test('the four jobs so far are scheduled once each', async () => {
  const { rows } = await admin.query(
    `select jobname, schedule, command, active from cron.job
     where jobname in ('purge-idle-guests', 'purge-old-lobbies', 'check-room', 'purge-old-games')
     order by jobname`,
  );
  const job = (jobname: string, schedule: string, command: string) => ({
    jobname,
    schedule,
    command: `select app.${command}()`,
    active: true,
  });
  expect(rows).toEqual([
    job('check-room', '45 * * * *', 'check_room'),
    job('purge-idle-guests', '0 15 * * *', 'purge_idle_guests'),
    job('purge-old-games', '20 15 * * *', 'purge_old_games'),
    job('purge-old-lobbies', '30 * * * *', 'purge_old_lobbies'),
  ]);
});
