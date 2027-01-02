import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { OFFICIAL_MAPS } from '../src/data/maps';
import { boundsDiagonalM, haversineM } from '../src/lib/geo';
import fixtures from '../src/lib/scoring.fixtures.json';
import type { Bounds } from '../src/lib/types';
import { admin, asAnon, asUser, closePools, newUser, rpc, rpcError } from './helpers';

type MapRow = {
  slug: string;
  name: string;
  description: string;
  bounds: Bounds;
  scale_m: number;
  location_count: number;
  kind: string;
  online: boolean;
};

type Badge = { slug: string; name: string; description: string; awarded_at: string | null };

type Profile = {
  id: string;
  nickname: string;
  avatar: number;
  xp: number;
  level: number;
  best_streak: number;
  daily_streak: number;
  games_played: number;
  best_score: number;
  badges: Badge[];
  is_me: boolean;
  is_admin: boolean;
  created_at: string;
  friendship: string | null;
  is_guest: boolean | null;
  friends: number | null;
  friend_requests: number | null;
};

afterAll(closePools);

/** The single value of a query run as the owner of the schema. */
async function scalar<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await admin.query<unknown[]>({ text: sql, values: params, rowMode: 'array' });
  return rows[0][0] as T;
}

test('scoring matches the shared fixture table', async () => {
  for (const { scaleM, cases } of fixtures)
    for (const [d, score] of cases)
      expect(await scalar('select app.score_for($1, $2)', [d, scaleM])).toBe(score);
  expect(await scalar('select app.score_for(null, 92045.016)')).toBe(0);
});

test('a guess from the other side of the world scores 0 on the smallest map', async () => {
  expect(await scalar('select app.score_for(20000000, 4878.073)')).toBe(0);
});

test('distance matches the TypeScript haversine to the millimetre', async () => {
  const skyTower = { lat: -36.84846, lng: 174.76219 };
  const pairs = [
    [skyTower, { lat: -36.78726, lng: 174.77337 }], // Takapuna Beach
    [skyTower, { lat: skyTower.lat + 0.00009, lng: skyTower.lng }], // 10 m north
  ];
  for (const [a, b] of pairs) {
    const metres = await scalar<number>('select app.haversine_m($1, $2, $3, $4)', [
      a.lat,
      a.lng,
      b.lat,
      b.lng,
    ]);
    expect(metres).toBeGreaterThan(9);
    expect(Math.abs(metres - haversineM(a, b))).toBeLessThan(0.001);
  }
});

test.each([
  [0, 1],
  [49, 1],
  [50, 2],
  [199, 2],
  [200, 3],
  [5000, 11],
])('%i XP is level %i', async (xp, level) => {
  expect(await scalar('select app.level_for($1)', [xp])).toBe(level);
});

const SETTINGS = { movement: 'move', time_limit_s: null, rounds: 5 };

test.each([
  SETTINGS,
  { ...SETTINGS, movement: 'nomove', time_limit_s: 10, rounds: 1 },
  { ...SETTINGS, movement: 'nmpz', time_limit_s: 600, rounds: 10 },
])('settings %j are valid', async (settings) => {
  expect(await scalar('select app.valid_settings($1)', [JSON.stringify(settings)])).toBe(true);
});

test.each([
  [null],
  [[]],
  ['move'],
  [{}],
  [{ ...SETTINGS, movement: 'fly' }],
  [{ ...SETTINGS, movement: null }],
  [{ ...SETTINGS, rounds: 0 }],
  [{ ...SETTINGS, rounds: 11 }],
  [{ ...SETTINGS, rounds: 2.5 }],
  [{ ...SETTINGS, rounds: '5' }],
  [{ ...SETTINGS, rounds: null }],
  [{ ...SETTINGS, time_limit_s: 9 }],
  [{ ...SETTINGS, time_limit_s: 601 }],
  [{ ...SETTINGS, time_limit_s: 30.5 }],
  [{ ...SETTINGS, time_limit_s: 'soon' }],
  [{ ...SETTINGS, extra: 1 }],
])('settings %j are not valid', async (settings) => {
  expect(await scalar('select app.valid_settings($1)', [JSON.stringify(settings)])).toBe(false);
});

test('a new user gets a profile with a generated nickname', async () => {
  const id = await newUser();
  const p = await rpc<Profile>(id, 'get_profile');
  expect(p.nickname).toMatch(/^[\p{L}]+ [\p{L}]+ \d{2,4}$/u);
  expect(p).toMatchObject({ xp: 0, level: 1, is_me: true, is_admin: false, games_played: 0 });
  expect(p).toMatchObject({ id, avatar: 0, best_streak: 0, daily_streak: 0, best_score: 0 });
  expect(p.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+00:00$/);
  expect(p.badges).toHaveLength(7);
  expect(p.badges.every((b) => b.awarded_at === null)).toBe(true);
  expect(p.badges.map((b) => [b.slug, b.name])).toEqual([
    ['first_game', 'First game'],
    ['perfect_round', 'Bullseye'],
    ['big_game', 'Twenty thousand'],
    ['daily_7', 'Seven days running'],
    ['streak_10', 'Ten suburbs straight'],
    ['first_win', 'First win'],
    ['first_map', 'Map maker'],
  ]);
});

test('a profile has these fields and no others, whoever asks', async () => {
  const [me, other] = [await newUser(), await newUser()];
  const fields = [
    'avatar',
    'badges',
    'best_score',
    'best_streak',
    'created_at',
    'daily_streak',
    'division',
    'friend_requests',
    'friends',
    'friendship',
    'games_played',
    'id',
    'is_admin',
    'is_guest',
    'is_me',
    'level',
    'medals',
    'nickname',
    'rating',
    'xp',
  ];
  const mine = await rpc<Profile>(me, 'get_profile');
  expect(Object.keys(mine).sort()).toEqual(fields);
  expect(mine).toMatchObject({ friendship: null, is_guest: true, friends: 0, friend_requests: 0 });
  const theirs = await rpc<Profile>(me, 'get_profile', { p_id: other });
  expect(Object.keys(theirs).sort()).toEqual(fields);
  expect(theirs).toMatchObject({
    friendship: 'none',
    is_guest: null,
    friends: null,
    friend_requests: null,
  });
});

test('every generated nickname is one a player could choose', async () => {
  const bad = await admin.query(
    `select n from (select app.random_nickname() as n from generate_series(1, 5000)) names
     where not app.valid_nickname(n)`,
  );
  expect(bad.rows).toEqual([]);
});

test('sign-up still works when no generated nickname is free', async () => {
  const nicknameOf = async (c: pg.PoolClient, id: string) => {
    await c.query('select test_support.create_user($1)', [id]);
    const { rows } = await c.query('select nickname from app.profiles where id = $1', [id]);
    return rows[0]?.nickname as string | undefined;
  };
  const c = await admin.connect();
  try {
    await c.query('begin'); // rolled back below, which restores the real generator
    await c.query(
      `create or replace function app.random_nickname() returns text language sql
       set search_path = '' as $$ select 'Only Name' $$`,
    );
    expect(await nicknameOf(c, randomUUID())).toBe('Only Name');
    const id = randomUUID();
    const fallback = await nicknameOf(c, id);
    expect(fallback).toBe(`Player ${id.replaceAll('-', '').slice(0, 12)}`);
    const { rows } = await c.query('select app.valid_nickname($1) as valid', [fallback]);
    expect(rows[0].valid).toBe(true);
  } finally {
    await c.query('rollback');
    c.release();
  }
});

test('list_maps returns the nine official maps in order, none online yet', async () => {
  const maps = await rpc<MapRow[]>(await newUser(), 'list_maps');
  expect(maps.map((m) => m.slug)).toEqual([
    'auckland',
    'city-centre',
    'central',
    'north-shore',
    'west',
    'south',
    'east',
    'waiheke',
    'north',
  ]);
  expect(maps[0].bounds).toEqual({ south: -37.12, west: 174.45, north: -36.55, east: 175.2 });
  expect(maps[0].scale_m).toBeCloseTo(boundsDiagonalM(maps[0].bounds), 3);
  for (const map of maps)
    expect(map).toEqual({
      slug: expect.any(String),
      name: expect.any(String),
      description: expect.any(String),
      bounds: expect.any(Object),
      scale_m: expect.any(Number),
      location_count: 0,
      kind: 'official',
      online: false,
    });
});

test('the official maps match the ones built into the browser game', async () => {
  const maps = await rpc<MapRow[]>(await newUser(), 'list_maps');
  for (const [i, { slug, name, description, bounds, scaleM }] of OFFICIAL_MAPS.entries()) {
    expect(maps[i]).toMatchObject({ slug, name, description, bounds });
    expect(maps[i].scale_m).toBeCloseTo(scaleM, 3);
  }
});

test.each([
  ['', 'invalid_nickname'],
  ['ab', 'invalid_nickname'],
  ['x'.repeat(21), 'invalid_nickname'],
  [' Kererū', 'invalid_nickname'],
  ['Kererū ', 'invalid_nickname'],
  ['Two  Spaces', 'invalid_nickname'],
  ['Two\nLines', 'invalid_nickname'],
  ['Under_score', 'invalid_nickname'],
  ['Tui 😀', 'invalid_nickname'],
  // Letters that show as nothing: the Hangul fillers.
  ['\u115F\u115F\u115F', 'invalid_nickname'],
  ['\u1160\u1160\u1160', 'invalid_nickname'],
  ['\u3164\u3164\u3164', 'invalid_nickname'],
  ['\uFFA0\uFFA0\uFFA0', 'invalid_nickname'],
  ['Tui\u3164', 'invalid_nickname'],
  [null, 'invalid_nickname'],
])('set_nickname(%j) fails with %s', async (nickname, code) => {
  expect(await rpcError(await newUser(), 'set_nickname', { p_nickname: nickname })).toBe(code);
});

test('set_nickname accepts macrons, and refuses a taken name in another case', async () => {
  const [a, b] = [await newUser(), await newUser()];
  const set = (uid: string, name: string) =>
    rpc<Profile>(uid, 'set_nickname', { p_nickname: name });
  expect((await set(a, 'Ōrākei Kid')).nickname).toBe('Ōrākei Kid');
  expect(await rpcError(b, 'set_nickname', { p_nickname: 'ōrākei kid' })).toBe('nickname_taken');
  expect((await rpc<Profile>(b, 'get_profile')).nickname).not.toBe('ōrākei kid');
  // The holder may change the case of their own name.
  expect((await set(a, 'ŌRĀKEI kid')).nickname).toBe('ŌRĀKEI kid');
});

test('set_nickname treats a macron typed as a separate mark as the same letter', async () => {
  const [a, b] = [await newUser(), await newUser()];
  const p_nickname = 'Pūkeko Fan'.normalize('NFD');
  const p = await rpc<Profile>(a, 'set_nickname', { p_nickname });
  expect(p.nickname).toBe('Pūkeko Fan'.normalize('NFC'));
  expect(await rpcError(b, 'set_nickname', { p_nickname })).toBe('nickname_taken');
});

test('set_nickname accepts 3 and 20 characters', async () => {
  const uid = await newUser();
  for (const name of ['Ōtā', 'Waitematā Walker 123'])
    expect((await rpc<Profile>(uid, 'set_nickname', { p_nickname: name })).nickname).toBe(name);
});

test('set_nickname refuses a blocked word however it is spaced or cased', async () => {
  const uid = await newUser();
  const word = await scalar<string>('select word from app.blocked_words order by word limit 1');
  for (const name of [word, word.toUpperCase(), `Mr ${word}`, [...word].join(' '), `x${word}x`])
    expect(await rpcError(uid, 'set_nickname', { p_nickname: name })).toBe('invalid_nickname');
});

test('anon can call ping and nothing else', async () => {
  expect(await rpc(null, 'ping')).toBe(true);
  expect(await rpcError(null, 'list_maps')).toMatch(/permission denied/);
  expect(await rpcError(null, 'get_profile')).toMatch(/permission denied/);
  await expect(asAnon((c) => c.query('select * from app.maps'))).rejects.toThrow(
    /permission denied/,
  );
});

test('a caller without a user id is not signed in', async () => {
  await expect(scalar('select app.uid()')).rejects.toThrow(/^not_signed_in$/);
});

test('no role but the owner can read a table or call a rule function directly', async () => {
  const uid = await newUser();
  for (const sql of [
    'select * from app.profiles',
    'select app.score_for(1, 1)',
    'select app.profile_json(null, null)',
  ])
    await expect(asUser(uid, (c) => c.query(sql))).rejects.toThrow(/permission denied/);
});

test('every app table has row-level security on, no policies and no grants', async () => {
  const { rows } = await admin.query<{ name: string; rls: boolean; readable: boolean }>(
    `select c.relname as name, c.relrowsecurity as rls,
            has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
            or has_any_column_privilege('authenticated', c.oid, 'select, insert, update, references')
            or has_table_privilege('anon', c.oid, 'delete, truncate, trigger')
            or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') as readable
     from pg_class c
     where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p')
     order by c.relname`,
  );
  expect(rows.map((r) => r.name)).toEqual(
    expect.arrayContaining(['admin_claims', 'badges', 'maps', 'profile_badges', 'profiles']),
  );
  expect(rows.filter((r) => !r.rls || r.readable)).toEqual([]);
  expect(await scalar(`select count(*)::int from pg_policies where schemaname = 'app'`)).toBe(0);
});

test('every function in public and app has an empty search_path or is a sql wrapper, and none is executable by anon except ping', async () => {
  const { rows } = await admin.query<{ name: string; safe: boolean; anon: boolean }>(
    `select p.oid::regprocedure::text as name,
            coalesce(p.proconfig @> array['search_path=""'], false)
            or (p.pronamespace = 'public'::regnamespace and l.lanname = 'sql' and not p.prosecdef)
              as safe,
            has_function_privilege('anon', p.oid, 'execute') as anon
     from pg_proc p join pg_language l on l.oid = p.prolang
     where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)`,
  );
  expect(rows.length).toBeGreaterThan(4);
  expect(rows.filter((r) => !r.safe).map((r) => r.name)).toEqual([]);
  expect(rows.filter((r) => r.anon).map((r) => r.name)).toEqual(['ping()']);
});

test('get_profile of another player hides who is an admin', async () => {
  const [a, b] = [await newUser(), await newUser()];
  await admin.query('update app.profiles set is_admin = true where id = $1', [a]);
  expect(await rpc(a, 'get_profile')).toMatchObject({ id: a, is_me: true, is_admin: true });
  expect(await rpc(b, 'get_profile', { p_id: a })).toMatchObject({
    id: a,
    is_me: false,
    is_admin: false,
  });
});

test('get_profile shows earned badges, and a daily streak only while it is alive', async () => {
  const uid = await newUser();
  const streakAfter = async (daysAgo: number) => {
    await admin.query(
      `update app.profiles set daily_streak = 4,
         daily_last = (now() at time zone 'Pacific/Auckland')::date - $2::int where id = $1`,
      [uid, daysAgo],
    );
    return (await rpc<Profile>(uid, 'get_profile')).daily_streak;
  };
  expect([await streakAfter(0), await streakAfter(1), await streakAfter(2)]).toEqual([4, 4, 0]);

  await admin.query(`insert into app.profile_badges values ($1, 'big_game', now())`, [uid]);
  const { badges } = await rpc<Profile>(uid, 'get_profile');
  expect(badges.filter((b) => b.awarded_at !== null).map((b) => b.slug)).toEqual(['big_game']);
});

test('get_profile of an unknown id fails with not_allowed', async () => {
  const uid = await newUser();
  expect(await rpcError(uid, 'get_profile', { p_id: randomUUID() })).toBe('not_allowed');
});
