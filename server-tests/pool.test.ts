import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { loadSuburbs, makeAdmin, mockPanoId, resetPool, seedPool } from './fixtures';
import { admin, closePools, newUser, overlap, rpc, rpcError } from './helpers';

type Profile = { is_admin: boolean };
type MapRow = { slug: string; location_count: number; online: boolean };
type Status = {
  suburbs: number;
  checked: number[];
  verified_by_map: Record<string, number>;
  stale: { id: number; lat: number; lng: number }[];
};
type SavedLocation = {
  id: number;
  pano_id: string | null;
  status: string;
  suburb: string | null;
  maps: string[];
};

const SKY_TOWER = { lat: -36.8485, lng: 174.7623 };
const TAKAPUNA = { lat: -36.7879, lng: 174.7745 };
const HENDERSON = { lat: -36.8785, lng: 174.6305 };
const OREWA = { lat: -36.5874, lng: 174.6953 };
const LONG_BAY = { lat: -36.69, lng: 174.745 };
const NORTH_MAP_MIGRATION = new URL(
  '../supabase/migrations/20270104000100_north_map.sql',
  import.meta.url,
);

let adminUid: string;

beforeAll(async () => {
  adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
});
beforeEach(resetPool);
afterAll(async () => {
  await resetPool();
  await closePools();
});

const verified = (ext_id: number, point: { lat: number; lng: number }) => ({
  ext_id,
  ...point,
  pano_id: mockPanoId(point),
});
const rejected = (ext_id: number, point: { lat: number; lng: number }) => ({
  ext_id,
  ...point,
  pano_id: null,
});

const save = (rows: unknown[]) => rpc<number>(adminUid, 'admin_save_checked', { p_rows: rows });
const status = () => rpc<Status>(adminUid, 'admin_status');

async function mapRow(slug: string): Promise<MapRow> {
  const maps = await rpc<MapRow[]>(adminUid, 'list_maps');
  return maps.find((m) => m.slug === slug)!;
}

/** What the database holds for a candidate. */
async function saved(extId: number): Promise<SavedLocation> {
  const { rows } = await admin.query<SavedLocation>(
    `select l.id::int, l.pano_id, l.status, s.name as suburb,
            array(select m.slug from app.map_locations ml join app.maps m on m.id = ml.map_id
                  where ml.location_id = l.id order by m.id) as maps
     from app.locations l left join app.suburbs s on s.id = l.suburb_id
     where l.ext_id = $1`,
    [extId],
  );
  return rows[0];
}

/** Store a one-time admin code, as the owner of the project does. */
async function addCode(code: string, lifetime: string): Promise<void> {
  await admin.query(`insert into app.admin_claims values ($1, now() + $2::interval)`, [
    createHash('sha256').update(code).digest('hex'),
    lifetime,
  ]);
}

test('admin RPCs refuse a player who is not an admin', async () => {
  const player = await newUser();
  expect(await rpcError(player, 'admin_status')).toBe('not_allowed');
  expect(await rpcError(player, 'admin_load_suburbs', { p_features: [] })).toBe('not_allowed');
  expect(await rpcError(player, 'admin_save_checked', { p_rows: [] })).toBe('not_allowed');
  expect(await rpcError(player, 'admin_recheck', { p_rows: [] })).toBe('not_allowed');
});

test('claim_admin with the right code makes the caller an admin, once', async () => {
  const [a, b] = [await newUser(), await newUser()];
  await addCode('open-sesame-123', '1 hour');
  expect(await rpc(a, 'claim_admin', { p_code: 'open-sesame-123' })).toBe(true);
  expect((await rpc<Profile>(a, 'get_profile')).is_admin).toBe(true);
  expect(await rpcError(b, 'claim_admin', { p_code: 'open-sesame-123' })).toBe('not_allowed');
  expect((await rpc<Profile>(b, 'get_profile')).is_admin).toBe(false);
});

test('claim_admin refuses a wrong or expired code', async () => {
  const player = await newUser();
  await addCode('still-good-456', '1 hour');
  await addCode('too-late-789', '-1 second');
  for (const p_code of ['still-good-457', 'too-late-789', '', null])
    expect(await rpcError(player, 'claim_admin', { p_code })).toBe('not_allowed');
  expect((await rpc<Profile>(player, 'get_profile')).is_admin).toBe(false);
});

test('admin_load_suburbs loads all 284 suburbs and is repeatable', async () => {
  await loadSuburbs(adminUid);
  await loadSuburbs(adminUid);
  expect((await status()).suburbs).toBe(284);
});

test('admin_load_suburbs repairs a self-crossing outline, and updates a suburb it already has', async () => {
  const feature = (name: string, aliases: string[]) => ({
    type: 'Feature',
    properties: { id: 'test:bow-tie', name, kind: 'island', aliases },
    geometry: {
      type: 'Polygon',
      coordinates: [[[175, -36.6], [175.01, -36.61], [175.01, -36.6], [175, -36.61], [175, -36.6]]],
    },
  });
  try {
    const load = (f: unknown) => rpc(adminUid, 'admin_load_suburbs', { p_features: [f] });
    expect(await load(feature('Old name', []))).toBe(1);
    expect(await load(feature('New name', ['Bow Tie']))).toBe(1);
    const { rows } = await admin.query(
      `select name, kind, aliases, extensions.ST_IsValid(geom) as valid,
              extensions.ST_NumGeometries(geom) as parts
       from app.suburbs where id = 'test:bow-tie'`,
    );
    expect(rows).toEqual([
      { name: 'New name', kind: 'island', aliases: ['Bow Tie'], valid: true, parts: 2 },
    ]);
  } finally {
    await admin.query(`delete from app.suburbs where id = 'test:bow-tie'`);
  }
});

/** The name of the suburb that `app.suburb_at` gives for a point. */
async function suburbAt(lat: number, lng: number): Promise<string | null> {
  const { rows } = await admin.query<{ name: string | null }>(
    'select (select name from app.suburbs where id = app.suburb_at($1, $2)) as name',
    [lat, lng],
  );
  return rows[0].name;
}

test.each([
  [-36.8485, 174.7623, 'Auckland Central'], // Sky Tower
  [-36.7879, 174.7745, 'Takapuna'], // Takapuna Beach
  [-36.779, 175.0088, 'Oneroa'], // the beach at Oneroa Bay
  [-36.831, 174.746, 'Northcote Point'], // Harbour Bridge, 26 m off the polygon
  [-36.7688, 175.0088, 'Oneroa'], // sea, 140 m north of the polygon
  [-36.79, 174.7794, 'Takapuna'], // sea, 143 m east of the polygon
])('suburb_at(%f, %f) is %s', async (lat, lng, name) => {
  expect(await suburbAt(lat, lng)).toBe(name);
});

test('suburb_at is null in the middle of the Hauraki Gulf', async () => {
  expect(await suburbAt(-36.7, 174.95)).toBeNull();
});

test('suburb_at is null just over 150 m from the nearest suburb', async () => {
  expect(await suburbAt(-36.7686, 175.0088)).toBeNull(); // 161 m north of Oneroa
  expect(await suburbAt(-36.79, 174.7796)).toBeNull(); // 156 m east of Takapuna
});

test('admin_save_checked saves verified and rejected rows, tags suburb and maps, and counts', async () => {
  expect(await save([verified(12, SKY_TOWER), rejected(7, HENDERSON)])).toBe(2);
  expect(await saved(12)).toMatchObject({
    pano_id: 'mock--36.848500,174.762300',
    status: 'verified',
    suburb: 'Auckland Central',
    maps: ['auckland', 'city-centre', 'central'],
  });
  expect(await saved(7)).toMatchObject({ pano_id: null, status: 'rejected', suburb: 'Henderson' });
  const now = await status();
  expect(now.checked).toEqual([7, 12]);
  expect(now.stale).toEqual([]);
  expect(now.verified_by_map).toEqual({
    auckland: 1,
    'city-centre': 1,
    central: 1,
    'north-shore': 0,
    west: 0,
    south: 0,
    east: 0,
    waiheke: 0,
    north: 0,
  });
});

test('a location on the edge of a map belongs to it', async () => {
  await save([verified(1, { lat: -36.83, lng: 174.75 })]);
  expect((await saved(1)).maps).toEqual(['auckland', 'central', 'north-shore']);
});

test('a location north of Long Bay is on the north map and on All Auckland', async () => {
  await save([verified(1, OREWA), verified(2, LONG_BAY)]);
  expect((await saved(1)).maps).toEqual(['auckland', 'north']);
  expect((await saved(2)).maps).toEqual(['auckland', 'north-shore']);
  expect(await mapRow('north')).toMatchObject({ location_count: 1 });
});

test('the north map migration takes in the locations that were checked before it', async () => {
  await save([verified(1, OREWA), rejected(2, OREWA), verified(3, LONG_BAY)]);
  // As the pool was before there was a north map.
  await admin.query(
    `delete from app.map_locations
     where map_id = (select id from app.maps where slug = 'north')`,
  );
  await admin.query('select app.refresh_map_counts()');
  expect(await mapRow('north')).toMatchObject({ location_count: 0 });

  await admin.query(readFileSync(NORTH_MAP_MIGRATION, 'utf8'));

  expect((await saved(1)).maps).toEqual(['auckland', 'north']);
  expect((await saved(2)).maps).toEqual(['auckland', 'north']);
  expect((await saved(3)).maps).toEqual(['auckland', 'north-shore']);
  expect(await mapRow('north')).toMatchObject({ location_count: 1 });
});

test('saving the same ext_id again updates it instead of adding a row', async () => {
  await save([verified(1, SKY_TOWER)]);
  const { id } = await saved(1);
  await save([verified(1, TAKAPUNA)]);
  expect(await saved(1)).toEqual({
    id,
    pano_id: mockPanoId(TAKAPUNA),
    status: 'verified',
    suburb: 'Takapuna',
    maps: ['auckland', 'north-shore'],
  });
  await save([rejected(1, TAKAPUNA)]);
  expect(await saved(1)).toMatchObject({ id, pano_id: null, status: 'rejected' });
  const now = await status();
  expect(now.checked).toEqual([1]);
  expect(now.verified_by_map).toMatchObject({ auckland: 0, 'city-centre': 0, 'north-shore': 0 });
});

test('admin_save_checked refuses a point outside the All Auckland bounds and more than 500 rows', async () => {
  const many = Array.from({ length: 501 }, (_, i) => verified(i + 1, SKY_TOWER));
  const refused = (p_rows: unknown) => rpcError(adminUid, 'admin_save_checked', { p_rows });
  expect(await refused([verified(1, SKY_TOWER), verified(2, { lat: -36.5, lng: 174.76 })])).toBe(
    'invalid_guess',
  );
  expect(await refused(many)).toBe('invalid_guess');
  expect(await refused([{ ext_id: 1, lat: SKY_TOWER.lat, pano_id: 'mock-x' }])).toBe('invalid_guess');
  expect(await refused([verified(1, SKY_TOWER), rejected(1, HENDERSON)])).toBe('invalid_guess');
  expect(await refused({})).toBe('invalid_guess');
  expect((await status()).checked).toEqual([]);
  expect(await save(many.slice(0, 500))).toBe(500);
});

test('a map goes online at 150 verified locations', async () => {
  await seedPool(adminUid, { perMap: 149 });
  expect(await mapRow('city-centre')).toMatchObject({ location_count: 149, online: false });
  await save([verified(149 * 9 + 1, SKY_TOWER)]);
  expect(await mapRow('city-centre')).toMatchObject({ location_count: 150, online: true });
  expect(await mapRow('waiheke')).toMatchObject({ location_count: 149, online: false });
});

test('candidates saved at the same time are all counted', async () => {
  const results = await overlap(
    `select from app.maps where kind = 'official' order by id for no key update`,
    [],
    [1, 2].map((ext_id) => () => save([verified(ext_id, HENDERSON)])),
  );
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
  expect((await status()).verified_by_map).toMatchObject({ west: 2, auckland: 2 });
});

test('admin_recheck returns a stale location to verified with its new panorama, or rejects it', async () => {
  await save([verified(1, SKY_TOWER), verified(2, TAKAPUNA), verified(3, HENDERSON)]);
  const [moved, gone, fine] = [await saved(1), await saved(2), await saved(3)];
  await admin.query(`update app.locations set status = 'stale' where ext_id in (1, 2)`);
  await admin.query('select app.refresh_map_counts()');
  const before = await status();
  expect(before.stale).toEqual([
    { id: moved.id, ...SKY_TOWER },
    { id: gone.id, ...TAKAPUNA },
  ]);
  expect(before.verified_by_map.auckland).toBe(1);

  const p_rows = [
    { id: moved.id, pano_id: 'mock-new' },
    { id: gone.id, pano_id: null },
    { id: fine.id, pano_id: null }, // not stale, so left alone
  ];
  expect(await rpc(adminUid, 'admin_recheck', { p_rows })).toBe(2);
  expect(await saved(1)).toEqual({ ...moved, pano_id: 'mock-new' });
  expect(await saved(2)).toEqual({ ...gone, pano_id: null, status: 'rejected' });
  expect(await saved(3)).toEqual(fine);
  const after = await status();
  expect(after.stale).toEqual([]);
  expect(after.verified_by_map).toMatchObject({ auckland: 2, 'city-centre': 1, 'north-shore': 0 });
});
