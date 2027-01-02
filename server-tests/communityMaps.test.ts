import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { boundsDiagonalM, haversineM } from '../src/lib/geo';
import type { Bounds, LatLng } from '../src/lib/types';
import {
  addPlace,
  lineOfPlaces,
  loadSuburbs,
  makeAdmin,
  makeMap,
  MAP_PLACES,
  mockPanoId,
  resetPool,
  seedPool,
} from './fixtures';
import { admin, closePools, newUser, overlap, rpc, rpcError } from './helpers';
import {
  afterRestart,
  answerOf,
  joinAll,
  makeLobby,
  nextRound,
  offset,
  playLastRound,
  playRound,
  S90,
  startMatch,
  type State,
} from './party';

type CommunityMap = {
  slug: string;
  name: string;
  description: string;
  bounds: Bounds;
  scale_m: number;
  location_count: number;
  kind: string;
  online: boolean;
  author: { player_id: string; nickname: string } | null;
  plays: number;
  likes: number;
  liked: boolean;
  is_mine: boolean;
  published: boolean;
  published_at: string | null;
  created_at: string;
};
type Place = LatLng & { id: number; suburb_name: string | null; stale: boolean };
type Draft = { map: CommunityMap; places: Place[] };
type Page = { maps: CommunityMap[]; page: number; has_more: boolean };
type Published = {
  map: CommunityMap;
  new_badges: { slug: string; name: string; description: string }[];
};
type Handle = { game_id: string; map: CommunityMap; mode: string; status: string };
type Round = { round_no: number; target: { pano_id: string } };
type Summary = {
  total_score: number;
  xp_gained: number;
  new_badges: { slug: string }[];
  medals: unknown[];
};

const ANYWHERE = { movement: 'move', time_limit_s: null, rounds: 5 };
const MIDDLE: LatLng = { lat: -36.9, lng: 174.75 };
const TIME = expect.stringMatching(/\+00:00$/);

let adminUid: string;
let a: string; // the maker, in most tests
let b: string;
let c: string;

beforeAll(async () => {
  adminUid = await makeAdmin();
  await loadSuburbs(adminUid);
});
beforeEach(async () => {
  await resetPool();
  [a, b, c] = [await newUser(), await newUser(), await newUser()];
});
afterAll(async () => {
  await resetPool();
  await closePools();
});

const create = (uid: string, name: string | null = 'Bus stops', description: string | null = '') =>
  rpc<CommunityMap>(uid, 'create_map', { p_name: name, p_description: description });
const createError = (uid: string, name: string | null, description: string | null = '') =>
  rpcError(uid, 'create_map', { p_name: name, p_description: description });
const update = (slug: string, name: string, description: string) => ({
  p_slug: slug,
  p_name: name,
  p_description: description,
});
const getMap = (uid: string, slug: string) => rpc<CommunityMap>(uid, 'get_map', { p_slug: slug });
const getMapError = (uid: string, slug: string) => rpcError(uid, 'get_map', { p_slug: slug });
const draftOf = (uid: string, slug: string) => rpc<Draft>(uid, 'get_map_draft', { p_slug: slug });
const browse = (uid: string, sort = 'new', page = 1) =>
  rpc<Page>(uid, 'browse_maps', { p_sort: sort, p_page: page });
const listed = async (uid: string, sort?: string) =>
  (await browse(uid, sort)).maps.map((map) => map.slug);
const publish = (uid: string, slug: string, published = true) =>
  rpc<Published>(uid, 'publish_map', { p_slug: slug, p_published: published });
const removeArgs = (slug: string, id: number) => ({ p_slug: slug, p_place_id: id });
const deleteMap = (uid: string, slug: string) => rpc<true>(uid, 'delete_map', { p_slug: slug });
const like = (uid: string, slug: string, liked = true) =>
  rpc<{ likes: number; liked: boolean }>(uid, 'like_map', { p_slug: slug, p_liked: liked });
const placeArgs = (slug: string, at: LatLng, panoId: string | null = mockPanoId(at)) => ({
  p_slug: slug,
  p_lat: at.lat,
  p_lng: at.lng,
  p_pano_id: panoId,
});

const startArgs = (slug: string, rounds = 5) => ({
  p_map_slug: slug,
  p_settings: { ...ANYWHERE, rounds },
});
const start = (uid: string, slug: string, rounds = 5) =>
  rpc<Handle>(uid, 'start_game', startArgs(slug, rounds));
const startChallenge = (uid: string, slug: string) =>
  rpc<Handle>(uid, 'start_game', { p_map_slug: null, p_settings: null, p_challenge_slug: slug });
const makeChallenge = async (uid: string, slug: string) =>
  (await rpc<{ slug: string }>(uid, 'create_challenge', startArgs(slug))).slug;
const report = (uid: string, gameId: string, roundNo = 1) =>
  rpc<Round>(uid, 'report_bad_location', { p_game_id: gameId, p_round_no: roundNo });
const reportLive = (uid: string, state: State) =>
  rpc<State>(uid, 'match_report_bad', {
    p_match_id: state.match!.match_id,
    p_round_no: state.match!.round_no,
  });
const summaryOf = (uid: string, gameId: string) =>
  rpc<Summary>(uid, 'get_summary', { p_game_id: gameId });

/** The position that the fixtures encode in a made-up panorama ID. */
function positionOf(panoId: string): LatLng {
  const [lat, lng] = panoId.replace('mock-', '').split(',').map(Number);
  return { lat, lng };
}

/** Answer every round of a game where its place is, and return its summary. */
async function finish(uid: string, gameId: string, rounds = 5): Promise<Summary> {
  for (let n = 1; n <= rounds; n += 1) {
    const { target } = await rpc<Round>(uid, 'get_round', { p_game_id: gameId });
    const at = positionOf(target.pano_id);
    await rpc(uid, 'submit_guess', {
      p_game_id: gameId,
      p_round_no: n,
      p_lat: at.lat,
      p_lng: at.lng,
    });
  }
  return summaryOf(uid, gameId);
}

/** Play a one-round game on a map. */
async function playOnce(uid: string, slug: string): Promise<void> {
  await finish(uid, (await start(uid, slug, 1)).game_id, 1);
}

/** Start a match of these players on a map, with its first round. */
async function begin(players: string[], slug: string, mode = 'classic'): Promise<State> {
  const { lobby } = await makeLobby(players[0], { map: slug, mode, settings: S90 });
  await joinAll(lobby.code, players.slice(1));
  return startMatch(players[0], lobby.id);
}

/** Put this many made-up places on a map without asking the server's rules, around `at`. */
async function addRows(slug: string, count: number, at: LatLng, addedBy: string | null = null) {
  await admin.query(
    `with added as (
       insert into app.locations (lat, lng, pano_id, source, status, added_by)
       select $3::float8 + n * 0.0005, $4, 'mock-row-' || n, 'community', 'verified', $5
       from generate_series(1, $2::int) as n
       returning id
     )
     insert into app.map_locations (map_id, location_id)
     select m.id, added.id from app.maps m, added where m.slug = $1`,
    [slug, count, at.lat, at.lng, addedBy],
  );
  await admin.query('select app.refresh_map_counts()');
}

/** Give `uid` this many maps, made `hours` hours ago. */
async function addMaps(uid: string, count: number, hours: number): Promise<void> {
  await admin.query(
    `insert into app.maps (
       slug, name, description, kind, owner, south, west, north, east, scale_m, published, created_at)
     select app.random_slug(), 'Old map', '', 'community', $1, south, west, north, east, scale_m,
            false, now() - make_interval(hours => $3)
     from app.maps, generate_series(1, $2::int) where slug = 'auckland'`,
    [uid, count, hours],
  );
}

/** How a location is stored, by its panorama ID. For tests with one map at the place. */
async function stored(panoId: string) {
  const { rows } = await admin.query<{ id: string; status: string; suburb_id: string | null }>(
    'select id, status, suburb_id from app.locations where pano_id = $1',
    [panoId],
  );
  return rows[0];
}
const statusOf = async (at: LatLng) => (await stored(mockPanoId(at))).status;

/** Put the round being played in a solo game at this place. */
async function moveRound(gameId: string, at: LatLng): Promise<void> {
  const { rowCount } = await admin.query(
    `update app.game_rounds r set location_id = l.id
     from app.games g
     join app.map_locations ml on ml.map_id = g.map_id
     join app.locations l on l.id = ml.location_id and l.pano_id = $2
     where g.id = $1 and r.game_id = g.id and r.round_no = g.current_round`,
    [gameId, mockPanoId(at)],
  );
  expect(rowCount).toBe(1);
}

/** Report this place from a new game of `uid` on the map. */
async function reportPlace(uid: string, slug: string, at: LatLng): Promise<void> {
  const { game_id } = await start(uid, slug, 1);
  await moveRound(game_id, at);
  await report(uid, game_id);
}

async function purgeMaps(): Promise<number> {
  const { rows } = await admin.query<{ purged: number }>('select app.purge_maps() as purged');
  return rows[0].purged;
}

async function countRows(table: string, where: string, params: unknown[] = []): Promise<number> {
  const { rows } = await admin.query<{ n: number }>(
    `select count(*)::int as n from app.${table} where ${where}`,
    params,
  );
  return rows[0].n;
}

const errorsOf = (settled: PromiseSettledResult<unknown>[]) =>
  settled.flatMap((s) => (s.status === 'rejected' ? [(s.reason as Error).message] : []));

// Making a map ------------------------------------------------------------------------------------

test('create_map makes a draft only its maker can see', async () => {
  const map = await create(a, 'Bus stops', 'Shelters I have waited in.');
  const { nickname } = await rpc<{ nickname: string }>(a, 'get_profile');
  expect(map).toEqual({
    slug: expect.stringMatching(/^[a-z2-9]{8}$/),
    name: 'Bus stops',
    description: 'Shelters I have waited in.',
    bounds: { south: -37.12, west: 174.45, north: -36.55, east: 175.2 },
    scale_m: expect.any(Number),
    location_count: 0,
    kind: 'community',
    online: false,
    author: { player_id: a, nickname },
    plays: 0,
    likes: 0,
    liked: false,
    is_mine: true,
    published: false,
    published_at: null,
    created_at: TIME,
  });
  expect(await getMap(a, map.slug)).toEqual(map);
  expect(await draftOf(a, map.slug)).toEqual({ map, places: [] });
  const second = await create(a);
  expect(await rpc(a, 'my_maps')).toEqual([second, map]);

  expect(await getMapError(b, map.slug)).toBe('unknown_map');
  expect(await rpcError(b, 'get_map_draft', { p_slug: map.slug })).toBe('unknown_map');
  expect(await rpcError(b, 'like_map', { p_slug: map.slug, p_liked: true })).toBe('unknown_map');
  expect(await rpc(b, 'my_maps')).toEqual([]);
  expect(await listed(b)).toEqual([]);
  expect(await listed(a)).toEqual([]);
  expect(await getMapError(a, 'central')).toBe('unknown_map'); // official
  expect(await rpcError(a, 'get_map_draft', { p_slug: 'central' })).toBe('unknown_map');
});

test('the map functions are for signed-in players', async () => {
  for (const [fn, args] of [
    ['browse_maps', { p_sort: 'new', p_page: 1 }],
    ['my_maps', {}],
    ['get_map', { p_slug: 'x' }],
    ['create_map', { p_name: 'Bus stops', p_description: '' }],
    ['update_map', update('x', 'Bus stops', '')],
    ['get_map_draft', { p_slug: 'x' }],
    ['add_map_place', placeArgs('x', MIDDLE)],
    ['remove_map_place', removeArgs('x', 1)],
    ['publish_map', { p_slug: 'x', p_published: true }],
    ['delete_map', { p_slug: 'x' }],
    ['like_map', { p_slug: 'x', p_liked: true }],
  ] as const)
    expect(await rpcError(null, fn, args)).toMatch(/permission denied/);
});

test.each([
  'ab',
  'x'.repeat(41),
  ' Lead',
  'Trail ',
  'Two  spaces',
  'Tab\there',
  'Two\nlines',
  'Emoji 😀',
  'Slash/es',
  '\u3164\u3164\u3164', // a letter that shows as nothing
  '',
  null,
])('the name %j fails with invalid_name', async (name) => {
  expect(await createError(a, name)).toBe('invalid_name');
  const { slug } = await create(a);
  expect(await rpcError(a, 'update_map', { ...update(slug, '', ''), p_name: name })).toBe(
    'invalid_name',
  );
});

test.each([
  'Māngere’s Corners'.replace('’', "'"),
  'Bays & Beaches',
  'St. Heliers - Kohi',
  'Left, right, go!',
  '山の手 2',
  'x'.repeat(40),
])('the name %j is fine', async (name) => {
  expect((await create(a, name)).name).toBe(name);
});

test('a macron typed as a separate mark is stored as the single letter', async () => {
  const text = 'Ōrākei'.normalize('NFD');
  expect(await create(a, text, text)).toMatchObject({ name: 'Ōrākei', description: 'Ōrākei' });
});

test('a blocked word is refused in a name or a description however it is spaced or punctuated', async () => {
  const { rows } = await admin.query<{ word: string }>(
    'select word from app.blocked_words order by word limit 1',
  );
  const { word } = rows[0];
  const { slug } = await create(a);
  for (const text of [
    word,
    word.toUpperCase(),
    [...word].join(' '),
    [...word].join('.'),
    `x${word}x`,
  ]) {
    expect(await createError(a, text)).toBe('invalid_name');
    expect(await createError(a, 'Bus stops', text)).toBe('invalid_name');
    expect(await rpcError(a, 'update_map', update(slug, 'Bus stops', text))).toBe('invalid_name');
  }
  expect(await createError(a, 'Bus stops', [...word].join(' / '))).toBe('invalid_name');
});

test('a description over 140 characters, with a line break or with :// is refused', async () => {
  for (const text of [
    'x'.repeat(141),
    'Two\nlines',
    'Two\rlines',
    'Two\u2028lines',
    'See http://a.nz',
    null,
  ])
    expect(await createError(a, 'Bus stops', text)).toBe('invalid_name');
  for (const text of ['', 'x'.repeat(140), 'Ōrākei (mostly): 50% hills 😀'])
    expect((await create(a, 'Bus stops', text)).description).toBe(text);
});

test('an 11th map in a day and a 21st map fail with rate_limited', async () => {
  for (let n = 1; n <= 9; n += 1) await create(a);
  await deleteMap(a, (await create(a)).slug); // a deleted one still counts for the day
  expect(await createError(a, 'Bus stops')).toBe('rate_limited');
  expect(await create(b)).toMatchObject({ is_mine: true });

  await addMaps(c, 19, 25);
  const { slug } = await create(c); // the 20th
  expect(await createError(c, 'Bus stops')).toBe('rate_limited');
  await deleteMap(c, slug);
  expect(await create(c)).toMatchObject({ is_mine: true });
});

test('maps made at the same time cannot pass the limit together', async () => {
  await addMaps(a, 9, 1);
  const settled = await overlap(
    'select from app.profiles where id = $1 for no key update',
    [a],
    [1, 2, 3].map(() => () => create(a)),
  );
  expect(errorsOf(settled)).toEqual(['rate_limited', 'rate_limited']);
});

test('update_map changes the name and description of the caller’s own draft', async () => {
  const { slug } = await create(a);
  const args = update(slug, 'Ferry wharves', 'From Devonport round.');
  expect(await rpc(a, 'update_map', args)).toMatchObject({
    slug,
    name: 'Ferry wharves',
    description: 'From Devonport round.',
  });
  expect(await getMap(a, slug)).toMatchObject({ name: 'Ferry wharves' });
  expect(await rpcError(b, 'update_map', args)).toBe('unknown_map');
});

test('a full database refuses new maps and places with server_full, and still publishes', async () => {
  const slug = await makeMap(a, MAP_PLACES, { publish: false });
  await admin.query('update app.site_state set db_bytes = 420 * 1024 * 1024 + 1');
  expect(await createError(a, 'Bus stops')).toBe('server_full');
  const more = placeArgs(slug, offset(MIDDLE, -500));
  expect(await rpcError(a, 'add_map_place', more)).toBe('server_full');
  expect((await publish(a, slug)).map.published).toBe(true);
});

// Places ------------------------------------------------------------------------------------------

test('add_map_place stores the clicked point, its suburb and the panorama id', async () => {
  const { slug } = await create(a);
  const at = { lat: -36.878123, lng: 174.764567 };
  const added = await rpc<{ place: Place; location_count: number }>(
    a,
    'add_map_place',
    placeArgs(slug, at, 'mock_the-pano'),
  );
  expect(added).toEqual({
    place: { id: expect.any(Number), ...at, suburb_name: expect.any(String), stale: false },
    location_count: 1,
  });
  const { rows } = await admin.query(
    `select l.lat, l.lng, l.pano_id, l.source, l.status, l.ext_id, s.name as suburb_name,
            array(select m.slug from app.map_locations ml join app.maps m on m.id = ml.map_id
                  where ml.location_id = l.id) as maps
     from app.locations l join app.suburbs s on s.id = l.suburb_id where l.id = $1`,
    [added.place.id],
  );
  expect(rows).toEqual([
    {
      ...at,
      pano_id: 'mock_the-pano',
      source: 'community',
      status: 'verified',
      ext_id: null,
      suburb_name: added.place.suburb_name,
      maps: [slug], // never an official map
    },
  ]);

  const sea = { lat: -36.7, lng: 174.9 };
  const second = await rpc<{ place: Place }>(a, 'add_map_place', placeArgs(slug, sea));
  expect(second.place.suburb_name).toBeNull();
  const draft = await draftOf(a, slug);
  expect(draft.places).toEqual([added.place, second.place]); // oldest first
  expect(draft.map.location_count).toBe(2);
  expect(JSON.stringify(draft)).not.toContain('mock'); // panorama ids are never shown
});

test.each<[string, string, (slug: string) => Promise<[string, ReturnType<typeof placeArgs>]>]>([
  [
    'outside the All Auckland bounds',
    'invalid_place',
    async (slug) => [a, placeArgs(slug, { lat: -37.13, lng: 174.75 })],
  ],
  [
    'with half a position',
    'invalid_place',
    async (slug) => [a, { ...placeArgs(slug, MIDDLE), p_lat: NaN }],
  ],
  ['with no panorama id', 'invalid_place', async (slug) => [a, placeArgs(slug, MIDDLE, null)]],
  [
    'with a panorama id of 129 characters',
    'invalid_place',
    async (slug) => [a, placeArgs(slug, MIDDLE, 'x'.repeat(129))],
  ],
  [
    'with a space in its panorama id',
    'invalid_place',
    async (slug) => [a, placeArgs(slug, MIDDLE, 'mock pano')],
  ],
  [
    '29 m from another place',
    'place_too_close',
    async (slug) => {
      await addPlace(a, slug, MIDDLE);
      return [a, placeArgs(slug, offset(MIDDLE, 29))];
    },
  ],
  [
    'to a published map',
    'map_published',
    async (slug) => {
      await addRows(slug, 5, { lat: -36.95, lng: 174.8 });
      await publish(a, slug);
      return [a, placeArgs(slug, MIDDLE)];
    },
  ],
  ['to somebody else’s map', 'unknown_map', async (slug) => [b, placeArgs(slug, MIDDLE)]],
  [
    'as the 501st place',
    'map_full',
    async (slug) => {
      await addRows(slug, 500, { lat: -36.95, lng: 174.8 });
      return [a, placeArgs(slug, MIDDLE)];
    },
  ],
])('a place %s fails with %s', async (_, code, arrange) => {
  const { slug } = await create(a);
  const [uid, args] = await arrange(slug);
  const before = await draftOf(a, slug);
  expect(await rpcError(uid, 'add_map_place', args)).toBe(code);
  expect(await draftOf(a, slug)).toEqual(before);
});

test('a place 31 m from the others is fine, and so is a 128-character panorama id', async () => {
  const { slug } = await create(a);
  await addPlace(a, slug, MIDDLE);
  const args = placeArgs(slug, offset(MIDDLE, 31), 'x'.repeat(128));
  expect(await rpc(a, 'add_map_place', args)).toMatchObject({ location_count: 2 });
});

test('the 1,001st new place in 24 hours fails with rate_limited, also when earlier ones are removed', async () => {
  const [one, two, three] = [await create(a), await create(a), await create(a)];
  await addRows(one.slug, 499, { lat: -36.95, lng: 174.8 }, a);
  await addRows(two.slug, 500, { lat: -36.95, lng: 174.8 }, a);
  await admin.query(
    'delete from app.map_locations where map_id in (select id from app.maps where slug = $1)',
    [two.slug],
  );
  const places = lineOfPlaces(MIDDLE, 2);
  await addPlace(a, three.slug, places[0]); // the 1,000th
  const next = placeArgs(three.slug, places[1]);
  expect(await rpcError(a, 'add_map_place', next)).toBe('rate_limited');
  await admin.query(
    `update app.locations set checked_at = now() - interval '25 hours' where added_by = $1`,
    [a],
  );
  expect(await rpc(a, 'add_map_place', next)).toMatchObject({ location_count: 2 });
});

test('places added at the same time cannot pass 500 or come within 30 m together', async () => {
  const { slug } = await create(a);
  const lock = 'select from app.maps where slug = $1 for no key update';
  const near = [0, 10, 20].map((m) => () => addPlace(a, slug, offset(MIDDLE, m)));
  expect(errorsOf(await overlap(lock, [slug], near))).toEqual([
    'place_too_close',
    'place_too_close',
  ]);
  expect((await draftOf(a, slug)).places).toHaveLength(1);

  await addRows(slug, 498, { lat: -36.95, lng: 174.8 });
  const far = lineOfPlaces({ lat: -36.9, lng: 174.7 }, 3).map((at) => () => addPlace(a, slug, at));
  expect(errorsOf(await overlap(lock, [slug], far))).toEqual(['map_full', 'map_full']);
  const { map, places } = await draftOf(a, slug);
  expect([map.location_count, places.length]).toEqual([500, 500]);
});

test('remove_map_place takes a place off the caller’s own draft, and an unknown one changes nothing', async () => {
  const slug = await makeMap(a, MAP_PLACES, { publish: false });
  const other = await makeMap(b, MAP_PLACES, { publish: false });
  const [first, ...rest] = (await draftOf(a, slug)).places;
  expect(await rpcError(b, 'remove_map_place', removeArgs(slug, first.id))).toBe('unknown_map');
  expect(await rpc(a, 'remove_map_place', removeArgs(slug, first.id))).toEqual({
    location_count: 4,
  });
  for (const id of [first.id, 999_999_999, (await draftOf(b, other)).places[0].id])
    expect(await rpc(a, 'remove_map_place', removeArgs(slug, id))).toEqual({ location_count: 4 });
  expect((await draftOf(a, slug)).places).toEqual(rest);
  expect((await draftOf(b, other)).places).toHaveLength(5);
});

// Publishing --------------------------------------------------------------------------------------

test('publish_map needs five places, puts the map on the list and gives first_map once', async () => {
  const slug = await makeMap(a, MAP_PLACES.slice(0, 4), { publish: false });
  const args = { p_slug: slug, p_published: true };
  expect(await rpcError(a, 'publish_map', args)).toBe('not_enough_places');
  const { place } = await addPlace(a, slug, MAP_PLACES[4]);
  await admin.query(`update app.locations set status = 'stale' where id = $1`, [place.id]);
  expect(await rpcError(a, 'publish_map', args)).toBe('not_enough_places'); // four are verified
  await admin.query(`update app.locations set status = 'verified' where id = $1`, [place.id]);

  expect(await rpcError(b, 'publish_map', args)).toBe('unknown_map');
  const { map, new_badges } = await publish(a, slug);
  expect(map).toMatchObject({ published: true, online: true, published_at: TIME, is_mine: true });
  expect(new_badges).toEqual([
    { slug: 'first_map', name: 'Map maker', description: 'Publish a map of your own.' },
  ]);
  expect(await getMap(b, slug)).toEqual({ ...map, is_mine: false });
  expect((await browse(b)).maps).toEqual([{ ...map, is_mine: false }]);

  expect(await publish(a, slug)).toEqual({ map, new_badges: [] });
  const second = await makeMap(a, MAP_PLACES, { publish: false });
  expect((await publish(a, second)).new_badges).toEqual([]);
});

test('the bounds are the rectangle of the places and the scale its diagonal', async () => {
  const places = [
    { lat: -36.93, lng: 174.7 },
    { lat: -36.9, lng: 174.72 },
    { lat: -36.88, lng: 174.84 },
    { lat: -36.85, lng: 174.78 },
    { lat: -36.89, lng: 174.75 },
  ];
  const { map } = await publish(a, await makeMap(a, places, { publish: false }));
  const bounds = { south: -36.93, west: 174.7, north: -36.85, east: 174.84 };
  expect(map.bounds).toEqual(bounds);
  expect(map.scale_m).toBeCloseTo(boundsDiagonalM(bounds), 3);
});

test.each([
  ['in a straight line', lineOfPlaces(MIDDLE, 5, 31)],
  [
    'within 100 m',
    [
      [0, 0],
      [0, 0.0009],
      [0.0008, 0],
      [0.0008, 0.0009],
      [0.0004, 0.00045],
    ].map(([lat, lng]) => ({ lat: MIDDLE.lat + lat, lng: MIDDLE.lng + lng })),
  ],
])('five places %s get a 2,000 m diagonal around the same centre', async (_, places) => {
  const { map } = await publish(a, await makeMap(a, places, { publish: false }));
  const { south, west, north, east } = map.bounds;
  expect(boundsDiagonalM(map.bounds)).toBeCloseTo(2000, 0);
  expect(map.scale_m).toBeCloseTo(2000, 0);
  expect(map.scale_m).toBeGreaterThanOrEqual(2000);
  const [lats, lngs] = [places.map((p) => p.lat), places.map((p) => p.lng)];
  const [minLat, maxLat] = [Math.min(...lats), Math.max(...lats)];
  const [minLng, maxLng] = [Math.min(...lngs), Math.max(...lngs)];
  const centre = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
  expect(haversineM(centre, { lat: (south + north) / 2, lng: (west + east) / 2 })).toBeLessThan(1);
  // Every side moves out by the same distance.
  const up = haversineM({ lat: maxLat, lng: centre.lng }, { lat: north, lng: centre.lng });
  const right = haversineM({ lat: centre.lat, lng: maxLng }, { lat: centre.lat, lng: east });
  expect(Math.abs(up - right)).toBeLessThan(1);
});

// Without room around them, a map could show no more than a line, and no pin could be put beside it.
test.each<[string, LatLng[]]>([
  ['one meridian, 4 km long', lineOfPlaces(MIDDLE, 5, 1_000)],
  ['one meridian, just under 2 km long', lineOfPlaces(MIDDLE, 5, 499)],
  [
    'one parallel, 4 km long',
    [0, 1, 2, 3, 4].map((n) => ({ lat: MIDDLE.lat, lng: MIDDLE.lng + n * 0.011 })),
  ],
])('places on %s get a map at least 1,000 m wide and high', async (_, places) => {
  const { map } = await publish(a, await makeMap(a, places, { publish: false }));
  const { south, west, north, east } = map.bounds;
  const lat = (south + north) / 2;
  expect(haversineM({ lat, lng: west }, { lat, lng: east })).toBeGreaterThan(999.9);
  expect(haversineM({ lat: south, lng: west }, { lat: north, lng: west })).toBeGreaterThan(999.9);
  expect(map.scale_m).toBeCloseTo(Math.max(2000, boundsDiagonalM(map.bounds)), 1);
  // The places stay in the middle.
  const centre = { lat, lng: (west + east) / 2 };
  const [first, last] = [places[0], places[4]];
  const middle = { lat: (first.lat + last.lat) / 2, lng: (first.lng + last.lng) / 2 };
  expect(haversineM(centre, middle)).toBeLessThan(1);
});

test('a published map must be unpublished to be changed, and can be published again', async () => {
  const slug = await makeMap(a);
  const before = await getMap(a, slug);
  const { places } = await draftOf(a, slug);
  const edits: [string, Record<string, unknown>][] = [
    ['update_map', update(slug, 'Ferry wharves', '')],
    ['add_map_place', placeArgs(slug, offset(MIDDLE, -2000))],
    ['remove_map_place', removeArgs(slug, places[4].id)],
  ];
  for (const [fn, args] of edits) expect(await rpcError(a, fn, args)).toBe('map_published');
  expect(await getMap(a, slug)).toEqual(before);

  expect((await publish(a, slug, false)).map).toMatchObject({ published: false, online: false });
  expect(await getMapError(b, slug)).toBe('unknown_map');
  expect(await listed(b)).toEqual([]);
  for (const [fn, args] of edits) await rpc(a, fn, args);

  const again = await publish(a, slug);
  expect(again.new_badges).toEqual([]);
  expect(again.map).toMatchObject({
    name: 'Ferry wharves',
    location_count: 5,
    published: true,
    published_at: before.published_at, // it is no newer than it was
  });
  expect(again.map.bounds.south).toBeLessThan(before.bounds.south);
  expect(await listed(b)).toEqual([slug]);
});

test('delete_map hides the map from everyone at once', async () => {
  const slug = await makeMap(a);
  expect(await rpcError(b, 'delete_map', { p_slug: slug })).toBe('unknown_map');
  expect(await deleteMap(a, slug)).toBe(true);
  for (const uid of [a, b]) {
    expect(await getMapError(uid, slug)).toBe('unknown_map');
    expect(await listed(uid)).toEqual([]);
  }
  expect(await rpc(a, 'my_maps')).toEqual([]);
  for (const [fn, args] of [
    ['get_map_draft', { p_slug: slug }],
    ['publish_map', { p_slug: slug, p_published: true }],
    ['update_map', update(slug, 'Ferry wharves', '')],
    ['add_map_place', placeArgs(slug, offset(MIDDLE, -2000))],
    ['delete_map', { p_slug: slug }],
  ] as const)
    expect(await rpcError(a, fn, args)).toBe('unknown_map');
  expect(await rpcError(b, 'like_map', { p_slug: slug, p_liked: true })).toBe('unknown_map');
});

// Finding maps ------------------------------------------------------------------------------------

test('browse_maps sorts by plays, likes or newest, 24 a page, without drafts and maps under five places', async () => {
  const [old, middle, recent] = [await makeMap(a), await makeMap(a), await makeMap(a)];
  const set = (slug: string, plays: number, likes: number, hours: number) =>
    admin.query(
      `update app.maps set plays = $2, likes = $3, published_at = now() - make_interval(hours => $4)
       where slug = $1`,
      [slug, plays, likes, hours],
    );
  await set(old, 5, 1, 3);
  await set(middle, 9, 1, 2);
  await set(recent, 5, 7, 1);
  await makeMap(a, MAP_PLACES, { publish: false });
  const short = await makeMap(b);
  await reportPlace(b, short, MAP_PLACES[0]);

  expect(await listed(c, 'plays')).toEqual([middle, recent, old]); // the newer first on a tie
  expect(await listed(c, 'likes')).toEqual([recent, middle, old]);
  expect(await listed(c, 'new')).toEqual([recent, middle, old]);
  for (const sort of ['oldest', null])
    expect(await rpcError(c, 'browse_maps', { p_sort: sort, p_page: 1 })).toBe('invalid_settings');

  // 24 more, all older, make 27.
  await admin.query(
    `with copies as (
       insert into app.maps (slug, name, description, kind, owner, south, west, north, east, scale_m,
                             published, published_at, location_count)
       select app.random_slug(), name, '', kind, owner, south, west, north, east, scale_m, true,
              now() - make_interval(days => n), 5
       from app.maps, generate_series(1, 24) as n where slug = $1
       returning id
     ) select from copies`,
    [old],
  );
  const first = await browse(c, 'new', 1);
  expect(first).toMatchObject({ page: 1, has_more: true });
  expect(first.maps).toHaveLength(24);
  const second = await browse(c, 'new', 2);
  expect(second).toMatchObject({ page: 2, has_more: false });
  expect(second.maps).toHaveLength(3);
  expect(new Set([...first.maps, ...second.maps].map((map) => map.slug)).size).toBe(27);
  expect(await browse(c, 'new', 3)).toEqual({ maps: [], page: 3, has_more: false });
  expect(await browse(c, 'new', 0)).toEqual(first);
  expect(await browse(c, 'new', 2_147_483_647)).toMatchObject({ maps: [], has_more: false });
});

test('like and unlike count each player once; liking your own fails with not_allowed', async () => {
  const slug = await makeMap(a);
  expect(await like(b, slug)).toEqual({ likes: 1, liked: true });
  expect(await like(b, slug)).toEqual({ likes: 1, liked: true });
  expect(await like(c, slug)).toEqual({ likes: 2, liked: true });
  expect(await getMap(b, slug)).toMatchObject({ likes: 2, liked: true });
  expect(await getMap(a, slug)).toMatchObject({ likes: 2, liked: false });
  expect(await like(b, slug, false)).toEqual({ likes: 1, liked: false });
  expect(await like(b, slug, false)).toEqual({ likes: 1, liked: false });
  expect(await rpcError(a, 'like_map', { p_slug: slug, p_liked: true })).toBe('not_allowed');
  expect(await rpcError(b, 'like_map', { p_slug: 'central', p_liked: true })).toBe('unknown_map');
});

test('likes at the same time are all counted', async () => {
  const slug = await makeMap(a);
  const settled = await overlap(
    'select from app.maps where slug = $1 for no key update',
    [slug],
    [b, b, c].map((uid) => () => like(uid, slug)),
  );
  expect(errorsOf(settled)).toEqual([]);
  expect((await getMap(a, slug)).likes).toBe(2);
});

// Playing -----------------------------------------------------------------------------------------

test('plays counts the different players who finished a game or match there, without the maker', async () => {
  const slug = await makeMap(a);
  const plays = async () => (await getMap(a, slug)).plays;
  await start(b, slug);
  await playOnce(a, slug);
  expect(await plays()).toBe(0);
  await playOnce(b, slug);
  await playOnce(b, slug);
  expect(await plays()).toBe(1);

  // A match counts those who stay to the end: not the one who leaves, and not the maker.
  const quitter = await newUser();
  const s = await begin([a, b, c, quitter], slug);
  const matchId = s.match!.match_id;
  await rpc(quitter, 'leave_lobby', { p_lobby_id: s.lobby.id });
  await playRound(s, { [a]: answerOf(s), [b]: null, [c]: null });
  expect(await plays()).toBe(1);
  for (let n = 2; n <= 5; n += 1) {
    const state = await nextRound(a, matchId);
    await playRound(state, { [a]: answerOf(state), [b]: null, [c]: null });
  }
  expect(await plays()).toBe(2);

  // One that nobody plays counts for nobody.
  const idle = await begin([await newUser(), await newUser()], slug);
  const [first, second] = idle.members.map((member) => member.player_id);
  await playRound(idle, { [first]: null, [second]: null });
  const last = await nextRound(first, idle.match!.match_id);
  expect((await playRound(last, { [first]: null, [second]: null })).match!.status).toBe(
    'abandoned',
  );
  expect(await plays()).toBe(2);
});

test('players who finish at the same time are all counted', async () => {
  const slug = await makeMap(a);
  const finishes = await Promise.all(
    [b, c].map(async (uid) => {
      const { game_id } = await start(uid, slug, 1);
      const pin = { p_game_id: game_id, p_round_no: 1, p_lat: null, p_lng: null };
      return () => rpc(uid, 'submit_guess', pin);
    }),
  );
  const lock = 'select from app.maps where slug = $1 for no key update';
  expect(errorsOf(await overlap(lock, [slug], finishes))).toEqual([]);
  expect((await getMap(a, slug)).plays).toBe(2);
});

test('a community map plays in start_game, start_streak, create_challenge and every party mode', async () => {
  const slug = await makeMap(a);
  const map = await getMap(b, slug);
  const shape = { slug, kind: 'community', online: true, scale_m: map.scale_m, bounds: map.bounds };
  const panos = MAP_PLACES.map(mockPanoId);

  const game = await start(b, slug);
  expect(game).toMatchObject({ mode: 'classic', status: 'active', map: shape });
  expect((await finish(b, game.game_id)).total_score).toBe(25000);
  const streak = await rpc<Handle>(b, 'start_streak', { p_map_slug: slug });
  expect(streak).toMatchObject({ mode: 'streak', map: shape });
  const round = await rpc<Round>(b, 'get_round', { p_game_id: streak.game_id });
  expect(panos).toContain(round.target.pano_id);

  const challenge = await makeChallenge(b, slug);
  expect(await rpc(c, 'get_challenge', { p_slug: challenge })).toMatchObject({ map: shape });
  const { game_id } = await startChallenge(c, challenge);
  expect((await finish(c, game_id)).total_score).toBe(25000);

  for (const mode of ['classic', 'duel', 'team_duel', 'last_standing', 'survival']) {
    const players = [await newUser(), await newUser()];
    if (['last_standing', 'survival'].includes(mode)) players.push(await newUser());
    const state = await begin(players, slug, mode);
    expect(state.lobby.map).toMatchObject(shape);
    expect(state.match).toMatchObject({ mode, map: shape, round_no: 1, phase: 'guessing' });
    expect(panos).toContain(state.match!.target!.pano_id);
  }

  // A party can change to it, and asking for more rounds than it has places deals none.
  const { lobby } = await makeLobby(b, { map: slug });
  const change = { p_lobby_id: lobby.id, p_mode: 'duel', p_map_slug: slug, p_settings: S90 };
  expect(await rpc<State>(b, 'update_lobby', change)).toMatchObject({ lobby: { map: shape } });
  expect(await rpcError(b, 'start_game', startArgs(slug, 6))).toBe('no_locations');
});

/** The errors of everything that could start or plan a game on a map. */
async function startErrors(uid: string, slug: string): Promise<string[]> {
  const choices = { p_mode: 'classic', p_map_slug: slug, p_settings: S90 };
  const errors: string[] = [];
  for (const [fn, args] of [
    ['start_game', startArgs(slug)],
    ['start_streak', { p_map_slug: slug }],
    ['create_challenge', startArgs(slug)],
    ['create_lobby', choices],
  ] as const)
    errors.push(await rpcError(uid, fn, args));
  return errors;
}

test('a draft or a deleted map cannot be started: unknown_map', async () => {
  const unknown = Array(4).fill('unknown_map');
  const draft = await makeMap(a, MAP_PLACES, { publish: false });
  for (const uid of [a, b]) expect(await startErrors(uid, draft)).toEqual(unknown);
  const deleted = await makeMap(a);
  await deleteMap(a, deleted);
  expect(await startErrors(a, deleted)).toEqual(unknown);

  // One under five verified places is there, but cannot be played now.
  const short = await makeMap(a);
  await reportPlace(a, short, MAP_PLACES[0]);
  expect(await getMap(b, short)).toMatchObject({ location_count: 4, online: false });
  expect(await startErrors(b, short)).toEqual(Array(4).fill('no_locations'));
});

test('a party whose map was taken off the list must choose another before it starts', async () => {
  const slug = await makeMap(a);
  const { lobby } = await makeLobby(b, { map: slug });
  await joinAll(lobby.code, [c]);
  await publish(a, slug, false);
  expect(await rpcError(b, 'start_match', { p_lobby_id: lobby.id })).toBe('unknown_map');
  await publish(a, slug);
  expect((await startMatch(b, lobby.id)).match).toMatchObject({ round_no: 1 });
});

test('games there give XP and first_game, but no medal, no score badge, no best streak and no leaderboard', async () => {
  const slug = await makeMap(a, lineOfPlaces({ lat: -36.93, lng: 174.75 }, 12));
  const summary = await finish(b, (await start(b, slug)).game_id);
  expect(summary).toMatchObject({ total_score: 25000, xp_gained: 250, medals: [] });
  expect(summary.new_badges.map((badge) => badge.slug)).toEqual(['first_game']);

  const { game_id } = await rpc<Handle>(b, 'start_streak', { p_map_slug: slug });
  for (let n = 1; n <= 12; n += 1) {
    const { target } = await rpc<Round>(b, 'get_round', { p_game_id: game_id });
    const at = positionOf(target.pano_id);
    const pin = { p_game_id: game_id, p_round_no: n, p_lat: at.lat, p_lng: at.lng };
    expect(await rpc(b, 'submit_streak_guess', pin)).toMatchObject({
      correct: true,
      streak: n,
      finished: n === 12, // it has no place left
      best_streak: 0,
    });
  }
  expect(await summaryOf(b, game_id)).toMatchObject({ xp_gained: 300, new_badges: [], streak: 12 });

  const profile = await rpc<{ badges: { slug: string; awarded_at: string | null }[] }>(
    b,
    'get_profile',
  );
  expect(profile).toMatchObject({
    xp: 550,
    best_score: 0,
    best_streak: 0,
    medals: { gold: 0, silver: 0, bronze: 0 },
  });
  const earned = profile.badges.filter((badge) => badge.awarded_at !== null);
  expect(earned.map((badge) => badge.slug)).toEqual(['first_game']);
  const board = { p_map_slug: slug, p_movement: 'move', p_period: 'all' };
  expect(await rpcError(b, 'leaderboard', board)).toBe('unknown_map');
});

test('a duel on a five-place map ends after the fifth round with the higher health winning', async () => {
  const slug = await makeMap(a);
  let state = await begin([b, c], slug, 'duel');
  const matchId = state.match!.match_id;
  const places = new Set<string>();
  for (let n = 1; n <= 5; n += 1) {
    expect(state.match).toMatchObject({ round_no: n, phase: 'guessing' });
    places.add(state.match!.target!.pano_id);
    const at = answerOf(state);
    const after = await playRound(state, { [b]: offset(at, 40), [c]: at });
    expect(after.match).toMatchObject({ phase: 'results', status: 'active' });
    state = await nextRound(b, matchId);
  }
  expect(places.size).toBe(5);
  expect(state.match).toMatchObject({
    status: 'finished',
    phase: 'over',
    round_no: 5,
    winners: [c],
  });
  const healthOf = (uid: string) =>
    state.match!.players.find((player) => player.player_id === uid)!.health!;
  expect(healthOf(c)).toBe(6000);
  expect(healthOf(b)).toBeGreaterThan(0);
  expect(healthOf(b)).toBeLessThan(6000);
});

// Bad places --------------------------------------------------------------------------------------

test('a dead panorama on a five-place map deals a used place again, never a reported one, solo and live', async () => {
  const slug = await makeMap(a);
  const panos = MAP_PLACES.map(mockPanoId);

  // All five places are in the game. The maker's reports also take the map under five places.
  for (const uid of [b, a]) {
    const { game_id } = await start(uid, slug);
    let current = (await rpc<Round>(uid, 'get_round', { p_game_id: game_id })).target.pano_id;
    const reported: string[] = [];
    for (let n = 1; n <= 3; n += 1) {
      reported.push(current);
      current = (await report(uid, game_id)).target.pano_id;
      expect(panos).toContain(current);
      expect(reported).not.toContain(current);
    }
    expect((await finish(uid, game_id)).total_score).toBe(25000);
  }

  const live = await makeMap(a);
  let state = await begin([b, c], live);
  const used: string[] = [];
  for (let n = 1; n <= 4; n += 1) {
    used.push(state.match!.target!.pano_id);
    await playRound(state, { [b]: answerOf(state), [c]: null });
    state = await nextRound(b, state.match!.match_id);
  }
  const reported = [state.match!.target!.pano_id];
  expect(used).not.toContain(reported[0]);
  for (let n = 1; n <= 2; n += 1) {
    state = await reportLive(b, state);
    const next = state.match!.target!.pano_id;
    expect(used).toContain(next);
    expect(reported).not.toContain(next);
    reported.push(next);
  }
  await afterRestart(state.match!.match_id);
  const done = await playLastRound(state, { [b]: answerOf(state), [c]: null });
  expect(done.match).toMatchObject({ status: 'finished', round_no: 5, winners: [b] });
});

test('a place swapped out while others are left does not come back', async () => {
  const slug = await makeMap(a);
  const { game_id } = await start(b, slug, 1);
  const seen = [(await rpc<Round>(b, 'get_round', { p_game_id: game_id })).target.pano_id];
  for (let n = 1; n <= 3; n += 1) seen.push((await report(b, game_id)).target.pano_id);
  expect(new Set(seen).size).toBe(4);
});

test('a place swapped out of a streak does not come back in a later round', async () => {
  const slug = await makeMap(a);
  const { game_id } = await rpc<Handle>(b, 'start_streak', { p_map_slug: slug });
  const dead = (await rpc<Round>(b, 'get_round', { p_game_id: game_id })).target.pano_id;
  await report(b, game_id);
  expect((await stored(dead)).status).toBe('verified'); // one player's report is not enough

  for (let n = 1; n <= 4; n += 1) {
    const { target } = await rpc<Round>(b, 'get_round', { p_game_id: game_id });
    expect(target.pano_id).not.toBe(dead);
    const at = positionOf(target.pano_id);
    const pin = { p_game_id: game_id, p_round_no: n, p_lat: at.lat, p_lng: at.lng };
    expect(await rpc(b, 'submit_streak_guess', pin)).toMatchObject({
      correct: true,
      streak: n,
      finished: n === 4, // only the dead place is left
    });
  }
});

test('a place goes stale after its maker’s report or two different players’, and then is not dealt', async () => {
  const slug = await makeMap(a, lineOfPlaces(MIDDLE, 7));
  const count = async () => (await getMap(a, slug)).location_count;
  const [byMaker, byTwo, other] = lineOfPlaces(MIDDLE, 3);
  await reportPlace(a, slug, byMaker);
  expect([await statusOf(byMaker), await count()]).toEqual(['stale', 6]);

  await reportPlace(b, slug, byTwo);
  await reportPlace(b, slug, byTwo); // the same player again
  expect([await statusOf(byTwo), await count()]).toEqual(['verified', 6]);
  // The second player reports it in a live match.
  const state = await begin([c, b], slug);
  await admin.query('update app.match_rounds set location_id = $2 where match_id = $1', [
    state.match!.match_id,
    (await stored(mockPanoId(byTwo))).id,
  ]);
  await reportLive(c, state);
  expect([await statusOf(byTwo), await count()]).toEqual(['stale', 5]);
  expect(await statusOf(other)).toBe('verified');

  const { places } = await draftOf(a, slug);
  expect(places.map((place) => place.stale)).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
    false,
  ]);
  const gone = [mockPanoId(byMaker), mockPanoId(byTwo)];
  for (let n = 1; n <= 5; n += 1) {
    const { game_id } = await start(b, slug);
    const { rows } = await admin.query<{ pano_id: string }>(
      `select l.pano_id from app.game_rounds r join app.locations l on l.id = r.location_id
       where r.game_id = $1`,
      [game_id],
    );
    expect(rows).toHaveLength(5);
    for (const { pano_id } of rows) expect(gone).not.toContain(pano_id);
  }
});

test('two players who report a place at the same time make it stale', async () => {
  const slug = await makeMap(a, lineOfPlaces(MIDDLE, 6));
  const reports = await Promise.all(
    [b, c].map(async (uid) => {
      const { game_id } = await start(uid, slug, 1);
      await moveRound(game_id, MIDDLE);
      return () => report(uid, game_id);
    }),
  );
  const lock = 'select from app.maps where slug = $1 for no key update';
  expect(errorsOf(await overlap(lock, [slug], reports))).toEqual([]);
  expect(await statusOf(MIDDLE)).toBe('stale');
  expect((await getMap(a, slug)).location_count).toBe(5);
});

test('a player past their ten reports a day makes no place stale, and the round is still swapped', async () => {
  const slug = await makeMap(a, lineOfPlaces(MIDDLE, 6));
  const { game_id } = await start(a, slug, 1);
  await playOnce(a, slug);
  await admin.query(`update app.games set bad_reports = 10 where player_id = $1 and id <> $2`, [
    a,
    game_id,
  ]);
  await moveRound(game_id, MIDDLE);
  expect((await report(a, game_id)).target.pano_id).not.toBe(mockPanoId(MIDDLE));
  expect(await statusOf(MIDDLE)).toBe('verified');
});

test('the pool page’s recheck brings a stale community place back and recounts its map', async () => {
  const slug = await makeMap(a);
  await reportPlace(b, slug, MAP_PLACES[0]);
  await reportPlace(c, slug, MAP_PLACES[0]);
  expect((await getMap(a, slug)).location_count).toBe(4);
  const { stale } = await rpc<{ stale: { id: number }[] }>(adminUid, 'admin_status');
  expect(stale).toEqual([{ id: expect.any(Number), ...MAP_PLACES[0] }]);

  const recheck = (pano_id: string | null) =>
    rpc(adminUid, 'admin_recheck', { p_rows: [{ id: stale[0].id, pano_id }] });
  expect(await recheck(mockPanoId(MAP_PLACES[0]))).toBe(1);
  expect(await getMap(a, slug)).toMatchObject({ location_count: 5, online: true });
  // Reports from before the recheck no longer count.
  await reportPlace(b, slug, MAP_PLACES[0]);
  expect(await statusOf(MAP_PLACES[0])).toBe('verified');
  await reportPlace(c, slug, MAP_PLACES[0]);
  expect(await statusOf(MAP_PLACES[0])).toBe('stale');

  // One with no panorama left stays off, and its maker can tell.
  expect(await recheck(null)).toBe(1);
  const { map, places } = await draftOf(a, slug);
  expect(map.location_count).toBe(4);
  expect(places.map((place) => place.stale)).toEqual([true, false, false, false, false]);
});

// Changes while people play -----------------------------------------------------------------------

test.each<[string, (slug: string) => Promise<unknown>]>([
  ['unpublished', (slug) => publish(a, slug, false)],
  [
    'edited',
    async (slug) => {
      await publish(a, slug, false);
      for (const { id } of (await draftOf(a, slug)).places)
        await rpc(a, 'remove_map_place', removeArgs(slug, id));
      await purgeMaps();
    },
  ],
  [
    'deleted',
    async (slug) => {
      await deleteMap(a, slug);
      await purgeMaps();
    },
  ],
])(
  'a game and a challenge on a map that is %s meanwhile can still be finished',
  async (_, change) => {
    const slug = await makeMap(a);
    const game = await start(b, slug);
    const link = await makeChallenge(b, slug);
    const begun = await startChallenge(c, link);
    await rpc(c, 'get_round', { p_game_id: begun.game_id });
    await change(slug);

    // A dead panorama is still replaced, if need be by another place of the game.
    const { target } = await rpc<Round>(b, 'get_round', { p_game_id: game.game_id });
    expect((await report(b, game.game_id)).target.pano_id).not.toBe(target.pano_id);
    expect((await finish(b, game.game_id)).total_score).toBe(25000);
    expect((await finish(c, begun.game_id)).total_score).toBe(25000);
    // The link still works for those who have not opened it yet.
    const late = await newUser();
    expect((await finish(late, (await startChallenge(late, link)).game_id)).total_score).toBe(
      25000,
    );
    expect(await rpc(c, 'challenge_results', { p_slug: link })).toMatchObject({
      entries: [{ total_score: 25000 }, { total_score: 25000 }],
    });
  },
);

test('a match on a map that is deleted meanwhile plays on', async () => {
  const slug = await makeMap(a);
  let state = await begin([b, c], slug);
  await deleteMap(a, slug);
  await purgeMaps();
  for (let n = 1; n <= 4; n += 1) {
    await playRound(state, { [b]: answerOf(state), [c]: null });
    state = await nextRound(b, state.match!.match_id);
  }
  const done = await playLastRound(state, { [b]: answerOf(state), [c]: null });
  expect(done.match).toMatchObject({ status: 'finished', round_no: 5, winners: [b] });
});

// The clean-up ------------------------------------------------------------------------------------

test('purge_maps removes deleted maps nothing refers to, drafts without an owner and places on no map that nothing refers to', async () => {
  await seedPool(adminUid, { perMap: 1 });
  const pool = await countRows('locations', `source = 'pool'`);
  const exists = async (slug: string) => (await countRows('maps', 'slug = $1', [slug])) === 1;
  const goner = await newUser();

  const deleted = await makeMap(a);
  const orphan = await makeMap(goner, MAP_PLACES, { publish: false });
  const inGame = await makeMap(a);
  await start(b, inGame, 1);
  const inChallenge = await makeMap(a);
  await makeChallenge(b, inChallenge);
  const inLobby = await makeMap(a);
  await makeLobby(b, { map: inLobby });
  const inMatch = await makeMap(a);
  const state = await begin([b, c], inMatch);
  await rpc(b, 'leave_lobby', { p_lobby_id: state.lobby.id });
  await admin.query(
    `update app.lobbies set map_id = (select id from app.maps where slug = 'central') where id = $1`,
    [state.lobby.id],
  );
  for (const slug of [deleted, inGame, inChallenge, inLobby, inMatch]) await deleteMap(a, slug);
  const published = await makeMap(a);
  const draft = await makeMap(a, MAP_PLACES, { publish: false });
  const kept = [inGame, inChallenge, inLobby, inMatch, published, draft];
  await admin.query('delete from auth.users where id = $1', [goner]);

  // Places taken off a map: one in a game, one in a challenge, one in a match, and one in nothing.
  const edited = await makeMap(c, lineOfPlaces(MIDDLE, 8));
  const places = (await draftOf(c, edited)).places.map((place) => place.id);
  const { game_id } = await start(b, edited, 1);
  await admin.query('update app.game_rounds set location_id = $2 where game_id = $1', [
    game_id,
    places[0],
  ]);
  const link = await makeChallenge(b, edited);
  await admin.query('update app.challenges set location_ids = $2 where slug = $1', [
    link,
    [places[1], ...places.slice(4)],
  ]);
  await admin.query('update app.match_rounds set location_id = $2 where match_id = $1', [
    state.match!.match_id,
    places[2],
  ]);
  await publish(c, edited, false);
  for (const id of places.slice(0, 4)) await rpc(c, 'remove_map_place', removeArgs(edited, id));

  expect(await purgeMaps()).toBe(2);
  expect([await exists(deleted), await exists(orphan)]).toEqual([false, false]);
  for (const slug of [...kept, edited]) expect(await exists(slug)).toBe(true);
  const { rows } = await admin.query<{ id: number }>(
    'select id::int as id from app.locations where id = any ($1) order by id',
    [places],
  );
  expect(rows.map((row) => row.id)).toEqual(places.filter((id) => id !== places[3]));
  // Every other community place is on a map that stays.
  expect(await countRows('locations', `source = 'community'`)).toBe(5 * kept.length + 7);
  expect(await countRows('locations', `source = 'pool'`)).toBe(pool);
  expect(await countRows('maps', `kind = 'official'`)).toBe(8);
  expect(await purgeMaps()).toBe(0);
});

test('a guest who works on a map is still here, though they have never finished a game', async () => {
  const slug = await makeMap(a, MAP_PLACES, { publish: false });
  const spare = { lat: MIDDLE.lat + 0.05, lng: MIDDLE.lng };
  const steps: (() => Promise<unknown>)[] = [
    () => rpc(a, 'create_map', { p_name: 'Another one', p_description: '' }),
    () => addPlace(a, slug, spare),
    () => rpc(a, 'update_map', { p_slug: slug, p_name: 'New name', p_description: '' }),
    () => publish(a, slug),
    () => publish(a, slug, false),
  ];
  for (const step of steps) {
    await admin.query(
      `update app.profiles set last_seen_at = now() - interval '91 days' where id = $1`,
      [a],
    );
    await step();
    await admin.query('select app.purge_idle_guests()');
    expect(await countRows('profiles', 'id = $1', [a])).toBe(1);
  }
});

test('a maker who is purged leaves the published map behind with author null', async () => {
  const slug = await makeMap(a);
  await admin.query(
    `update app.profiles set last_seen_at = now() - interval '91 days' where id = $1`,
    [a],
  );
  await admin.query('select app.purge_idle_guests()');
  expect(await countRows('profiles', 'id = $1', [a])).toBe(0);
  await purgeMaps();
  const map = await getMap(b, slug);
  expect(map).toMatchObject({ author: null, is_mine: false, published: true, online: true });
  expect((await browse(b)).maps).toEqual([map]);
  expect(await like(b, slug)).toEqual({ likes: 1, liked: true });
  await playOnce(b, slug);
  expect((await getMap(b, slug)).plays).toBe(1);
});

test('the map clean-up runs once a day', async () => {
  const { rows } = await admin.query(
    `select schedule, command, active from cron.job where jobname = 'purge-maps'`,
  );
  expect(rows).toEqual([
    { schedule: '40 15 * * *', command: 'select app.purge_maps()', active: true },
  ]);
});

// The official maps -------------------------------------------------------------------------------

test('official maps deal, count and list as before', async () => {
  await seedPool(adminUid, { bySlug: { waiheke: 149 } });
  const slug = await makeMap(a);
  const maps = await rpc<CommunityMap[]>(b, 'list_maps');
  expect(maps).toHaveLength(8);
  expect(maps.map((map) => map.slug)).not.toContain(slug);
  for (const map of maps)
    expect(map).toMatchObject({ kind: 'official', online: map.slug !== 'waiheke' });
  expect(maps.find((map) => map.slug === 'west')!.location_count).toBe(160);
  expect(await rpcError(b, 'start_game', startArgs('waiheke'))).toBe('no_locations');

  const { game_id } = await start(b, 'west');
  const { target } = await rpc<Round>(b, 'get_round', { p_game_id: game_id });
  await report(b, game_id); // one report is enough here
  expect((await stored(target.pano_id)).status).toBe('stale');
  const summary = await finish(b, game_id);
  expect(summary.new_badges.map((badge) => badge.slug).sort()).toEqual([
    'big_game',
    'first_game',
    'perfect_round',
  ]);
  const after = await rpc<CommunityMap[]>(b, 'list_maps');
  expect(after.find((map) => map.slug === 'west')!.location_count).toBe(159);
  const board = { p_map_slug: 'west', p_movement: 'move', p_period: 'all' };
  expect(await rpc(b, 'leaderboard', board)).toMatchObject({ me: { total_score: 25000 } });
  // No community place is ever on an official map.
  const { rowCount } = await admin.query(
    `select from app.map_locations ml
     join app.maps m on m.id = ml.map_id and m.kind = 'official'
     join app.locations l on l.id = ml.location_id and l.source = 'community'`,
  );
  expect(rowCount).toBe(0);
});
