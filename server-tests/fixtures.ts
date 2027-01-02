import { readFileSync } from 'node:fs';
import { boundsContains } from '../src/lib/geo';
import type { Bounds, LatLng } from '../src/lib/types';
import { admin, newUser, rpc } from './helpers';
import { offset } from './party';

const SUBURBS_FILE = new URL('../data/geo/suburbs.geojson', import.meta.url);
const SUBURB_BATCH = 40;
const SAVE_BATCH = 500; // the most rows admin_save_checked takes

/** A new player who is an admin. */
export async function makeAdmin(): Promise<string> {
  const uid = await newUser();
  await admin.query('update app.profiles set is_admin = true where id = $1', [uid]);
  return uid;
}

/** Load every suburb the way the pool page does. */
export async function loadSuburbs(adminUid: string): Promise<void> {
  const { features } = JSON.parse(readFileSync(SUBURBS_FILE, 'utf8')) as { features: unknown[] };
  for (let i = 0; i < features.length; i += SUBURB_BATCH)
    await rpc(adminUid, 'admin_load_suburbs', { p_features: features.slice(i, i + SUBURB_BATCH) });
}

/** The made-up panorama ID of a point. It encodes the position, so a test can read the answer. */
export function mockPanoId({ lat, lng }: LatLng): string {
  return `mock-${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** Whether `outer` holds all of `inner`. */
function enclosesBounds(outer: Bounds, inner: Bounds): boolean {
  return (
    boundsContains(outer, { lat: inner.south, lng: inner.west }) &&
    boundsContains(outer, { lat: inner.north, lng: inner.east })
  );
}

/** `count` points spread over a grid inside `bounds`, none of them in an area of `avoid`. */
function gridPoints(bounds: Bounds, avoid: Bounds[], count: number): LatLng[] {
  for (let side = Math.ceil(Math.sqrt(count)); ; side += 1) {
    const free: LatLng[] = [];
    for (let row = 0; row < side; row += 1)
      for (let col = 0; col < side; col += 1) {
        const lat = bounds.south + ((row + 0.5) / side) * (bounds.north - bounds.south);
        const lng = bounds.west + ((col + 0.5) / side) * (bounds.east - bounds.west);
        const point = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
        if (!avoid.some((area) => boundsContains(area, point))) free.push(point);
      }
    if (free.length >= count)
      return Array.from({ length: count }, (_, i) => free[Math.floor((i * free.length) / count)]);
  }
}

/**
 * Save `perMap` verified locations for each official map, or the number `bySlug` gives for it,
 * with `ext_id` from 1. A map's points avoid every other map except those that enclose it. So on
 * an empty pool each map ends up with exactly that many, apart from `central` (which also holds
 * `city-centre`) and `auckland` (which holds them all).
 */
export async function seedPool(
  adminUid: string,
  { perMap = 160, bySlug = {} }: { perMap?: number; bySlug?: Record<string, number> } = {},
): Promise<void> {
  const maps = await rpc<{ slug: string; bounds: Bounds }[]>(adminUid, 'list_maps');
  const areas = maps.map((map) => map.bounds);
  const rows = maps
    .flatMap(({ slug, bounds }) =>
      gridPoints(
        bounds,
        areas.filter((other) => !enclosesBounds(other, bounds)),
        bySlug[slug] ?? perMap,
      ),
    )
    .map((point, i) => ({ ext_id: i + 1, ...point, pano_id: mockPanoId(point) }));
  for (let i = 0; i < rows.length; i += SAVE_BATCH)
    await rpc(adminUid, 'admin_save_checked', { p_rows: rows.slice(i, i + SAVE_BATCH) });
}

/** `count` points in a line going north from `start`, `gapM` metres apart. */
export function lineOfPlaces(start: LatLng, count: number, gapM = 500): LatLng[] {
  return Array.from({ length: count }, (_, i) => {
    const { lat, lng } = offset(start, i * gapM);
    return { lat: Number(lat.toFixed(6)), lng };
  });
}

/** Where `makeMap` puts its places: on the land of the `central` map, 500 m apart. */
export const MAP_PLACES = lineOfPlaces({ lat: -36.9, lng: 174.75 }, 5);

/** Add a place to a map of `owner` the way the map maker page does. */
export function addPlace(
  owner: string,
  slug: string,
  at: LatLng,
): Promise<{ place: { id: number }; location_count: number }> {
  return rpc(owner, 'add_map_place', {
    p_slug: slug,
    p_lat: at.lat,
    p_lng: at.lng,
    p_pano_id: mockPanoId(at),
  });
}

/** A new community map of `owner` with these places, published unless `opts` says not to. */
export async function makeMap(
  owner: string,
  places: LatLng[] = MAP_PLACES,
  { publish = true }: { publish?: boolean } = {},
): Promise<string> {
  const { slug } = await rpc<{ slug: string }>(owner, 'create_map', {
    p_name: 'A walk north',
    p_description: 'Five streets in a row.',
  });
  for (const at of places) await addPlace(owner, slug, at);
  if (publish) await rpc(owner, 'publish_map', { p_slug: slug, p_published: true });
  return slug;
}

/** What `uid` is called. */
export async function nicknameOf(uid: string): Promise<string> {
  return (await rpc<{ nickname: string }>(uid, 'get_profile')).nickname;
}

/** Ask `other` to be a friend of `uid`, the way the friends page does. */
export async function askFriend<T>(uid: string, other: string): Promise<T> {
  return rpc<T>(uid, 'friend_request', { p_nickname: await nicknameOf(other) });
}

/** Make the two friends: `one` asks and `two` accepts. */
export async function befriend(one: string, two: string): Promise<void> {
  await askFriend(one, two);
  await rpc(two, 'friend_answer', { p_player_id: one, p_accept: true });
}

/** Give `uid` this many new players as friends, without counting as requests. */
export async function addFriends(uid: string, count: number): Promise<void> {
  const { rows } = await admin.query<{ id: string }>(
    `select test_support.create_user(gen_random_uuid()) as id from generate_series(1, $1::int)`,
    [count],
  );
  await admin.query(
    `insert into app.friendships (requester, addressee, status, answered_at)
     select $1, id, 'accepted', now() from unnest($2::uuid[]) as id`,
    [uid, rows.map((row) => row.id)],
  );
}

/**
 * Empty the pool, the lobbies with their matches, all else that refers to them, the medals, the
 * ranked queue with its history and the community maps with their games, and forget how full the
 * database was. Suburbs stay.
 */
export async function resetPool(): Promise<void> {
  await admin.query(
    `truncate app.locations, app.map_locations, app.lobbies, app.explorer_progress,
       app.ranked_queue, app.rating_history cascade`,
  );
  for (const table of ['games', 'challenges'])
    await admin.query(
      `delete from app.${table} where map_id in (select id from app.maps where kind = 'community')`,
    );
  await admin.query(`delete from app.maps where kind = 'community'`);
  // Today's daily was dealt from the pool that has just gone; the next caller makes another.
  await admin.query('update app.challenges set daily_date = null where daily_date is not null');
  await admin.query('update app.site_state set db_bytes = 0');
  await admin.query('select app.refresh_map_counts()');
}
