# Phase 2: Accounts and Shared Play Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every visitor gets a guest account on a Supabase server, which deals verified Street View locations, scores guesses itself and adds saved games, leaderboards, a daily challenge, challenge links, Suburb Streak, profiles, XP and badges; the site keeps working in the browser alone when the server cannot be reached.

**Architecture:** Game rules live in Postgres functions in a private `app` schema, reached only through thin RPC wrappers in `public`; the browser signs in anonymously and calls RPCs through `supabase-js`. On the client a `hybridApi` sends each call to the server or to the Phase 1 in-browser backend, so solo screens still talk to one `GameApi`. Locations reach the server through an owner-only page that checks road-sampled candidates against Street View in the owner's browser.

**Tech Stack:** Supabase (Postgres 17, PostGIS, pg_cron, Auth anonymous sign-in, PostgREST), Supabase CLI local stack under Docker, `@supabase/supabase-js` v2, `pg`, Vitest, Playwright, plus the Phase 1 stack.

**Spec:** `docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md` ("Server design", "Locations", "Platform rules"). Research: `docs/superpowers/research/2027-01-01-digest.md` (sections `test-stack` and `supabase-facts`).

## Global Constraints

- Original branding only. No other game's name, art or layout in UI, copy, code, comments or commit messages.
- TypeScript `strict: true`. No `any` in exported signatures. Copy is NZ English. Every control is keyboard-operable with a visible focus ring and at least 44 px high; colours come from `src/ui/theme.css` tokens only.
- Components reach the backend only through `useApi()` (games) and `useOnline()` (everything else). Only `src/online/client.ts` imports `@supabase/supabase-js`.
- **Server layout.** Tables and rule functions live in schema `app`. Every table has row-level security enabled and no policies, and no grants to `anon` or `authenticated`. Rule functions are `security definer set search_path = ''`, with every PostGIS type, function and operator written `extensions.…` (operators as `operator(extensions.&&)`). Each API function is a `language sql security invoker` wrapper in `public` that calls its `app` function. For every function: `revoke execute … from public, anon` then `grant execute … to authenticated`, by full signature. Functions are only ever changed with `create or replace`. `authenticated` has `usage` on schema `app` and `execute` only on the `app` functions that a wrapper calls.
- **Identity.** Every rule function takes the caller from `auth.uid()` and fails with `not_signed_in` when it is null. No function accepts a player id, an answer position or a score from the client.
- **Errors.** Rule functions fail through `app.fail(code text)`, which raises `errcode 'P0001'` with the code as the message. Codes: `not_signed_in`, `unknown_map`, `unknown_game`, `invalid_settings`, `wrong_round`, `game_finished`, `game_not_finished`, `no_locations`, `invalid_guess`, `unknown_challenge`, `already_played`, `not_allowed`, `invalid_nickname`, `nickname_taken`, `rate_limited`. The client adds `server_unavailable`.
- **Shapes.** RPCs return `jsonb` in snake_case, as written in "RPC contract" below; the client converts keys to camelCase. Timestamps are ISO 8601 strings in UTC.
- **Rules.** Earth radius `6371008.8` m. Score `round(5000 × e^(−10 × max(0, d − 15) ÷ scale))`. A guess more than 2 s after the deadline is no guess. Settings are valid when `rounds` is 1 to 10, `time_limit_s` is null or 10 to 600, and `movement` is `move`, `nomove` or `nmpz`. Auckland time is `Pacific/Auckland`.
- **Google content.** Nothing Google returns is stored except panorama IDs. Panorama IDs are never committed to the repository or written to logs.
- **Tests never touch the hosted project.** Server tests run on the local Supabase CLI stack only.
- The `data-testid` values named in this plan are a contract with the end-to-end tests.
- Each task ends with `npm run lint && npm test && npm run build` passing (and `npm run test:server` for server tasks), then a commit.

## Review Focus

1. **The server is paused, unreachable or refuses sign-in.** The site still opens, says online features are unavailable, and a solo game starts and plays in the browser. Pinned in Task 6 (`hybridApi`, `client`) and Task 15.
2. **A player reaches for what is not theirs.** Another player's game id answers `unknown_game`; a second start of a daily or challenge resumes the unfinished game or answers `already_played`; results of a challenge not yet finished answer `not_allowed`; table reads and direct `app` calls by `anon` fail. Pinned in Tasks 1, 3 and 4.
3. **A location's panorama has gone.** `report_bad_location` swaps the round, marks the location `stale`, and stale locations are never dealt again until re-checked. Pinned in Task 3.
4. **A map with too few verified locations.** It is listed with `online: false`, `start_game` answers `no_locations`, and the client plays it from the in-browser set with a notice. Pinned in Tasks 2, 3 and 6.
5. **Late and repeated guesses.** A guess more than 2 s past the deadline scores 0 with `guess: null`; a repeat of an answered round answers `wrong_round`; two simultaneous submits record one. Pinned in Task 3.
6. **Nicknames people actually type.** Blank, 2 or 21 characters, leading or doubled spaces, emoji, a taken name in another case, a blocked word: each gets `invalid_nickname` or `nickname_taken`, and macrons are accepted. Pinned in Task 1 and Task 10.
7. **A pin in the harbour in Suburb Streak.** Within 150 m of a suburb it counts as that suburb; otherwise the guess is wrong and the result says no suburb was pinned. Pinned in Task 5.
8. **The owner closes the checking page half-way.** Reopening it carries on from the candidates not yet checked, and saving the same candidate twice changes nothing. Pinned in Tasks 2 and 12.

## RPC contract

All in `public`, all granted to `authenticated` only, except `ping` (also `anon`). Arguments are named as shown.

Shared shapes:

```text
map        {slug, name, description, bounds:{south,west,north,east}, scale_m, location_count, online}
settings   {movement, time_limit_s, rounds}
handle     {game_id, map, settings, mode, challenge_slug, status}      mode: classic|daily|challenge|streak   status: active|finished
round      {round_no, total_rounds, target:{pano_id}, heading, started_at, deadline, server_now, total_score}
result     {round_no, actual:{lat,lng}, guess:{lat,lng}|null, distance_m, score, total_score, finished}
summary    {game_id, map, settings, mode, challenge_slug, total_score, rounds:[result], finished_at,
            xp_gained, new_badges:[{slug,name,description}], streak}   streak: int for streak games, else null
challenge  {slug, map, settings, daily_date, creator_nickname, is_creator, players,
            my_game:{game_id,status,total_score}|null}
profile    {id, nickname, avatar, xp, level, best_streak, daily_streak, games_played, best_score,
            badges:[{slug,name,description,awarded_at}], is_me, is_admin, created_at}
```

`location_count` counts verified locations; `online` is `location_count >= 150`. `profile.badges` lists all seven badges, `awarded_at` null when not earned. `is_admin` is always false when `is_me` is false. `level = floor(sqrt(xp / 50)) + 1`. `daily_streak` reads 0 when the last daily played is older than yesterday (Auckland date).

| Function | Returns | Notes |
|---|---|---|
| `ping()` | `true` | |
| `list_maps()` | `[map]` | The eight official maps in spec order. |
| `start_game(p_map_slug text, p_settings jsonb, p_challenge_slug text default null)` | `handle` | With a challenge slug, map and settings come from the challenge and the other arguments are ignored. |
| `get_game(p_game_id uuid)` | `handle` | |
| `get_round(p_game_id uuid)` | `round` | Stamps `started_at` on first fetch. `total_rounds` is 0 for streak games. The client counts the time left from `server_now`, not from its own clock. |
| `submit_guess(p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)` | `result` | Both null means no guess. |
| `report_bad_location(p_game_id uuid, p_round_no int)` | `round` | At most three a game in every mode, then `rate_limited`; a location already rejected is swapped free. Past ten in a player's last 24 hours, or in a game older than that, the round is swapped but the location is not marked stale. |
| `get_summary(p_game_id uuid)` | `summary` | |
| `my_games(p_limit int default 20)` | `[{game_id, map_slug, map_name, mode, status, total_score, round_no, total_rounds, created_at, finished_at}]` | Newest first, at most 50. |
| `get_profile(p_id uuid default null)` | `profile` | Null means the caller. Unknown id: `not_allowed`. |
| `set_nickname(p_nickname text)` | `profile` | |
| `leaderboard(p_map_slug text, p_movement text, p_period text)` | `{entries:[{rank, player_id, nickname, level, total_score, finished_at, is_me}], me:{rank,total_score}|null}` | Period `all`, `week`, `day`. Top 50. |
| `get_daily()` | `challenge` | Creates today's on first request. |
| `create_challenge(p_map_slug text, p_settings jsonb)` | `challenge` | |
| `get_challenge(p_slug text)` | `challenge` | |
| `challenge_results(p_slug text)` | `{challenge, entries:[{rank, player_id, nickname, total_score, round_scores:[int], finished_at, is_me}]}` | |
| `start_streak(p_map_slug text)` | `handle` | Mode `streak`, settings `{move, null, 0}`. |
| `submit_streak_guess(p_game_id uuid, p_round_no int, p_lat float8, p_lng float8)` | `{round_no, correct, actual:{lat,lng}, guess:{lat,lng}, actual_suburb:{id,name,paths}, guess_suburb:{id,name}|null, streak, finished, best_streak}` | `paths` is `[[{lat,lng}]]`: every ring of the suburb, simplified to 10 m. |
| `claim_admin(p_code text)` | `true` | |
| `admin_status()` | `{suburbs, checked:[int], verified_by_map:{slug:int}, stale:[{id,lat,lng}]}` | `checked` is every `ext_id` already saved. |
| `admin_load_suburbs(p_features jsonb)` | `int` | GeoJSON features with properties `{id,name,kind,aliases}`. Upserts. |
| `admin_save_checked(p_rows jsonb)` | `int` | `[{ext_id,lat,lng,pano_id}]`; null `pano_id` means rejected. Upserts on `ext_id`. At most 500 rows. |
| `admin_recheck(p_rows jsonb)` | `int` | `[{id,pano_id}]` for stale locations. |

## File Map

| Path | Responsibility | Task |
|---|---|---|
| `supabase/config.*`, `scripts/stack/*`, `vitest.server.config.ts`, `server-tests/helpers.ts` | Local stack and server test harness | 1 |
| `supabase/migrations/20270101000100_foundation.sql`, `server-tests/foundation.test.ts` | Schema `app`, profiles, maps, maths, `ping`, `list_maps`, profile RPCs | 1 |
| `supabase/migrations/20270101000200_pool.sql`, `server-tests/pool.test.ts`, `server-tests/fixtures.ts` | Suburbs, locations, admin RPCs | 2 |
| `supabase/migrations/20270101000300_games.sql`, `server-tests/games.test.ts` | Solo game RPCs, XP, badges | 3 |
| `supabase/migrations/20270101000400_shared.sql`, `server-tests/shared.test.ts` | Challenges, daily, leaderboards | 4 |
| `supabase/migrations/20270101000500_streak.sql`, `server-tests/streak.test.ts` | Suburb Streak, guest purge | 5 |
| `src/app/config.ts`, `.env.example`, `src/lib/types.ts`, `src/lib/onlineTypes.ts`, `src/online/client.ts`, `src/online/supabaseApi.ts`, `src/online/camelize.ts`, `src/api/hybridApi.ts`, `src/api/index.ts`, `src/test/helpers.ts` | Client plumbing | 6 |
| `src/online/OnlineProvider.tsx`, `src/online/OnlineNotice.tsx`, `src/online/RequireOnline.tsx`, `src/app/*`, `src/main.tsx`, stub pages under `src/features/{daily,challenge,streak,leaderboards,profile,admin}/`, `.github/workflows/*`, `deploy/site.env` | App shell, routes, navigation, workflows | 7 |
| `src/game/*` (not streak), `src/features/play/*` | Game screen for server games, Phase 1 follow-ups | 8 |
| `src/features/daily/*`, `src/features/challenge/*` | Daily and challenge pages | 9 |
| `src/features/profile/*` | Profile page | 10 |
| `src/features/leaderboards/*` | Leaderboards page | 11 |
| `scripts/data/build_candidates.py`, `public/data/candidates.json`, `src/data/candidatesFile.test.ts` | Candidate pool file | 16 |
| `src/features/admin/*`, `src/pano/verify.ts`, `src/pano/lookup.ts` | Owner-only checking page | 12 |
| `src/features/streak/*`, `src/game/streak/*`, `src/map/*` (areas) | Suburb Streak screens | 13 |
| `playwright.server.config.ts`, `e2e-server/*`, `.github/workflows/ci.yml` (server e2e job) | End-to-end tests on the local stack | 14 |
| `README.md`, `docs/superpowers/HANDOFF.md` | Owner guide | 15 |

## Execution Order

Tracks run in parallel in separate worktrees; tasks in a track run in order.

- **Round 1:** track `s` (Tasks 1, 2, 3, 4, 5), track `c` (Tasks 6, 7), track `d` (Task 16).
- **Round 2** (after round 1 is merged): track `g` (Tasks 8, 9, 13), track `p` (Tasks 10, 11), track `a` (Task 12).
- **Round 3:** Task 14, then Task 15.
- Then one whole-branch review, one fix wave, and the release steps in "Release" below.

---

### Task 1: Local stack, server test harness and foundation migration

**Files:**
- Create: `supabase/config.jsonc` (from `docs/superpowers/research/test-stack-demo/supabase/config.jsonc`: anonymous sign-ins on, their rate limit 1000 an hour, `api.schemas` `["public"]`), `scripts/stack/setup.sh`, `scripts/stack/teardown.sh`, `scripts/stack/wait-ready.mjs`, `scripts/stack/bootstrap.sql` (all from the demo), `vitest.server.config.ts`, `server-tests/helpers.ts`, `server-tests/foundation.test.ts`, `supabase/migrations/20270101000100_foundation.sql`
- Modify: `package.json` (dev dependencies `supabase`, `pg`, `@types/pg`; scripts below), `.gitignore` (`.env.stack`, `supabase/.temp`, `supabase/.branches`), `eslint.config.js` (lint `server-tests`), `.github/workflows/ci.yml` (job `server`)

**Interfaces:**
- Produces npm scripts: `stack:up` (`bash scripts/stack/setup.sh`: starts the stack, applies every migration and `bootstrap.sql`, waits until Auth, REST and Realtime answer, writes `.env.stack` at the repository root), `stack:down`, `test:server` (`vitest run --config vitest.server.config.ts`; it runs `supabase db reset` once through a global setup so a changed migration is always applied, then re-applies `bootstrap.sql` and waits for readiness). Test files run one at a time (`fileParallelism: false`).
- Produces `server-tests/helpers.ts`: `admin: pg.Pool` (role `postgres`); `newUser(): Promise<string>` (a fresh row in `auth.users` shaped like an anonymous sign-in; returns its id); `asUser<T>(uid: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T>` and `asAnon` (one transaction as `authenticator` with role and `request.jwt.claims` set, as in the demo); `rpc<T>(uid: string | null, fn: string, args?: Record<string, unknown>): Promise<T>` (calls `public.<fn>` with named arguments as that user, or as `anon` for null, and returns the single jsonb value); `rpcError(uid, fn, args): Promise<string>` (the error message, failing the test if the call succeeds); `closePools()`.
- Produces SQL for later tasks: `app.fail(code text) returns void`; `app.uid() returns uuid` (fails `not_signed_in`); `app.haversine_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8`; `app.score_for(distance_m float8, scale_m float8) returns int` (null distance gives 0); `app.level_for(xp int) returns int`; `app.valid_settings(jsonb) returns boolean`; `app.map_json(app.maps) returns jsonb`; `app.profile_json(profile_id uuid, viewer uuid) returns jsonb`; tables `app.profiles(id uuid pk references auth.users on delete cascade, nickname text, avatar int, xp int default 0, rating int default 1000, best_streak int default 0, daily_streak int default 0, daily_last date, is_admin boolean default false, created_at timestamptz, last_seen_at timestamptz)` with a unique index on `lower(nickname)`; `app.maps(id int pk, slug text unique, name, description, kind text default 'official', owner uuid, south, west, north, east float8, scale_m float8, published boolean default true, location_count int default 0, plays int default 0, likes int default 0)`; `app.badges(slug text pk, name text, description text, sort int)`; `app.profile_badges(profile_id uuid, badge_slug text, awarded_at timestamptz, primary key (profile_id, badge_slug))`; `app.admin_claims(code_hash text pk, expires_at timestamptz)`.

The Docker exec root must sit on a short path (containerd refuses socket paths over 104 characters): default `TEST_STACK_DOCKER_DIR` to `$HOME/.pinpoint-stack`. Behind the build proxy the CLI must pull from Docker Hub (`SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io`), as the demo does.

- [ ] **Step 1: Bring the stack up from the repository.** Port the demo scripts, add the npm scripts, run `npm run stack:up`. Expected: it ends with `done` and `.env.stack` holds `API_URL`, `DB_URL`, `ANON_KEY`.

- [ ] **Step 2: Write `server-tests/helpers.ts` and the failing tests in `server-tests/foundation.test.ts`:**

```ts
test('scoring matches the shared fixture table', async () => {
  for (const { scaleM, cases } of fixtures)            // src/lib/scoring.fixtures.json
    for (const [d, score] of cases)
      expect(await scalar('select app.score_for($1, $2)', [d, scaleM])).toBe(score);
  expect(await scalar('select app.score_for(null, 92045.016)')).toBe(0);
});
test('distance matches the TypeScript haversine to the millimetre', async () => {
  // Sky Tower to Takapuna Beach, and two points 10 m apart; compare with haversineM from src/lib/geo
});
test('a new user gets a profile with a generated nickname', async () => {
  const p = await rpc<Profile>(await newUser(), 'get_profile');
  expect(p.nickname).toMatch(/^[\p{L}]+ [\p{L}]+ \d{2,4}$/u);
  expect(p).toMatchObject({ xp: 0, level: 1, is_me: true, is_admin: false, games_played: 0 });
  expect(p.badges).toHaveLength(7);
  expect(p.badges.every((b) => b.awarded_at === null)).toBe(true);
});
test('list_maps returns the eight official maps in order, none online yet', async () => {
  const maps = await rpc<MapRow[]>(uid, 'list_maps');
  expect(maps.map((m) => m.slug)).toEqual(['auckland','city-centre','central','north-shore','west','south','east','waiheke']);
  expect(maps[0].bounds).toEqual({ south: -37.12, west: 174.45, north: -36.55, east: 175.2 });
  expect(maps[0].scale_m).toBeCloseTo(boundsDiagonalM(maps[0].bounds), 3);   // src/lib/geo
  expect(maps.every((m) => m.online === false && m.location_count === 0)).toBe(true);
});
test.each([
  ['', 'invalid_nickname'], ['ab', 'invalid_nickname'], ['x'.repeat(21), 'invalid_nickname'],
  [' Kererū', 'invalid_nickname'], ['Two  Spaces', 'invalid_nickname'], ['Tui 😀', 'invalid_nickname'],
])('set_nickname(%j) fails with %s', …);
test('set_nickname accepts macrons, and refuses a taken name in another case', async () => {
  expect((await rpc<Profile>(a, 'set_nickname', { p_nickname: 'Ōrākei Kid' })).nickname).toBe('Ōrākei Kid');
  expect(await rpcError(b, 'set_nickname', { p_nickname: 'ōrākei kid' })).toBe('nickname_taken');
});
test('set_nickname refuses a blocked word however it is spaced or cased', …);   // invalid_nickname
test('anon can call ping and nothing else', async () => {
  expect(await rpc(null, 'ping')).toBe(true);
  expect(await rpcError(null, 'list_maps')).toMatch(/permission denied/);
});
test('no role but the owner can read a table or call a rule function directly', async () => {
  // as authenticated: `select * from app.profiles` -> permission denied;
  // `select app.score_for(1, 1)` -> permission denied (not an API function)
});
test('every app table has row-level security on and no policies', …);   // query pg_class / pg_policies
test('every function in public and app has an empty search_path or is a sql wrapper, and none is executable by anon except ping', …);  // query pg_proc, has_function_privilege
test('get_profile of an unknown id fails with not_allowed', …);
```

- [ ] **Step 3: Run `npm run test:server`.** Expected: FAIL, `function public.get_profile does not exist`.

- [ ] **Step 4: Write `20270101000100_foundation.sql`.** `create extension if not exists postgis with schema extensions`. The eight maps with the spec's bounds, `scale_m` from `app.haversine_m` of the bounds corners. Seven badges: `first_game` "First game", `perfect_round` "Bullseye" (a 5,000-point round), `big_game` "Twenty thousand" (20,000 or more in a five-round game), `daily_7` "Seven days running", `streak_10` "Ten suburbs straight", `first_win` "First win", `first_map` "Map maker". A trigger on `auth.users` after insert creates the profile; the nickname is `<adjective> <Auckland bird, tree or landform> <2 to 4 digits>` from two word lists of at least 24 words each, retried until unique. A nickname is valid when, after trimming nothing, it is 3 to 20 characters of letters (any script, so macrons pass), digits and single inner spaces, and its lower-cased form with spaces removed contains no word from a short blocklist table `app.blocked_words`. `ping`, `list_maps`, `get_profile`, `set_nickname` and their wrappers and grants.

- [ ] **Step 5: Run `npm run test:server`.** Expected: PASS.

- [ ] **Step 6: Add the CI job `server`** to `.github/workflows/ci.yml`: checkout, Node 22, `npm ci`, `npm run stack:up`, `npm run test:server`, and on failure the last 80 lines of each `supabase_` container's log.

- [ ] **Step 7: Commit** (`add local Supabase stack, server test harness and foundation schema`).

### Task 2: Suburbs, location pool and admin RPCs

**Files:**
- Create: `supabase/migrations/20270101000200_pool.sql`, `server-tests/pool.test.ts`, `server-tests/fixtures.ts`

**Interfaces:**
- Consumes: Task 1's helpers and SQL.
- Produces tables `app.suburbs(id text pk, name text, kind text, aliases text[], geom extensions.geometry(MultiPolygon, 4326))` with a GiST index; `app.locations(id bigint identity pk, ext_id int unique, lat float8, lng float8, pano_id text, suburb_id text references app.suburbs, source text default 'pool', status text check (status in ('verified','rejected','stale')), checked_at timestamptz)`; `app.map_locations(map_id int, location_id bigint, primary key (map_id, location_id))`.
- Produces `app.suburb_at(lat float8, lng float8) returns text`: the suburb containing the point, else the nearest within 150 m (geography distance), else null.
- Produces `app.refresh_map_counts() returns void`: sets each official map's `location_count` to its verified locations.
- Produces `server-tests/fixtures.ts`: `makeAdmin(): Promise<string>` (a user with `is_admin` set by the `postgres` role); `loadSuburbs(adminUid): Promise<void>` (posts `data/geo/suburbs.geojson` through `admin_load_suburbs` in batches of 40 features); `seedPool(adminUid, { perMap = 160 }): Promise<void>` (saves verified rows through `admin_save_checked`: `perMap` points spread on a grid inside each official map's bounds, `ext_id` from 1, `pano_id` `'mock-' || lat || ',' || lng` with six decimals); `resetPool(): Promise<void>` (truncates locations, map_locations, and every table added later that references them, as `postgres`).

- [ ] **Step 1: Write the failing tests in `server-tests/pool.test.ts`:**

```ts
test('admin RPCs refuse a player who is not an admin', …);      // each of the four: not_allowed
test('claim_admin with the right code makes the caller an admin, once', async () => {
  // postgres inserts sha256 hex of 'open-sesame-123' with expires_at in an hour
  expect(await rpc(a, 'claim_admin', { p_code: 'open-sesame-123' })).toBe(true);
  expect((await rpc<Profile>(a, 'get_profile')).is_admin).toBe(true);
  expect(await rpcError(b, 'claim_admin', { p_code: 'open-sesame-123' })).toBe('not_allowed');  // used up
});
test('claim_admin refuses a wrong or expired code', …);
test('admin_load_suburbs loads all 284 suburbs and is repeatable', async () => {
  await loadSuburbs(adminUid); await loadSuburbs(adminUid);
  expect((await rpc<Status>(adminUid, 'admin_status')).suburbs).toBe(284);
});
test.each([
  [-36.8485, 174.7623, 'Auckland Central'],     // Sky Tower
  [-36.7879, 174.7745, 'Takapuna'],              // Takapuna Beach
  [-36.7790, 175.0088, 'Oneroa'],                // foreshore, about 128 m off the polygon
])('suburb_at(%f, %f) is %s', …);
test('suburb_at is null in the middle of the Hauraki Gulf', …);   // -36.70, 174.95
test('admin_save_checked saves verified and rejected rows, tags suburb and maps, and counts', async () => {
  // one verified point at the Sky Tower, one rejected in Henderson
  // -> the verified one has the suburb of Auckland Central and is in maps auckland, city-centre and central
  // -> verified_by_map.auckland === 1, checked contains both ext_ids
});
test('saving the same ext_id again updates it instead of adding a row', …);
test('admin_save_checked refuses a point outside the All Auckland bounds and more than 500 rows', …);  // invalid_guess
test('a map goes online at 150 verified locations', async () => {
  await seedPool(adminUid, { perMap: 149 });  // city-centre: online false
  // add one more inside city-centre -> online true, location_count 150
});
test('admin_recheck returns a stale location to verified with its new panorama, or rejects it', …);
```

- [ ] **Step 2: Run `npm run test:server -- pool`.** Expected: FAIL.
- [ ] **Step 3: Write `20270101000200_pool.sql`.** `claim_admin` compares `encode(sha256(convert_to(p_code, 'utf8')), 'hex')` and deletes the code it used. `list_maps`' `location_count` and `online` now come from `app.maps.location_count`. Suburb geometries are made valid and forced to multipolygons on load.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add suburbs, location pool and admin functions`).

### Task 3: Solo game RPCs, XP and badges

**Files:**
- Create: `supabase/migrations/20270101000300_games.sql`, `server-tests/games.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces tables `app.games(id uuid pk default gen_random_uuid(), player_id uuid references app.profiles on delete cascade, map_id int, mode text, movement text, time_limit_s int, rounds int, challenge_id bigint, status text, total_score int default 0, current_round int default 1, streak int, xp_awarded int, badges_awarded text[], created_at, finished_at)`; `app.game_rounds(game_id uuid references app.games on delete cascade, round_no int, location_id bigint, heading int, started_at timestamptz, guess_lat float8, guess_lng float8, guess_suburb_id text, distance_m float8, score int, guessed_at timestamptz, primary key (game_id, round_no))`.
- Produces for Tasks 4 and 5: `app.own_game(p_game_id uuid) returns app.games` (locks the row `for update`; `unknown_game` unless it is the caller's); `app.deal_locations(p_map_id int, p_count int, p_exclude bigint[], p_need_suburb boolean default false) returns bigint[]` (random verified locations of the map, `no_locations` when there are too few or the map has under 150 verified); `app.create_game(p_map_id int, p_mode text, p_settings jsonb, p_location_ids bigint[], p_challenge_id bigint default null) returns app.games` (inserts the game and one round per location, with a random heading 0 to 359); `app.handle_json(app.games)`, `app.round_json(app.games)`; `app.finish_game(p_game_id uuid) returns void` (sets status, `finished_at`, XP, badges and `last_seen_at`; XP is `floor(total_score / 100)`; it is the only place badges `first_game`, `perfect_round` and `big_game` are awarded, and later tasks extend it with `create or replace`); `app.award_badge(p_profile uuid, p_slug text) returns boolean` (true when newly awarded).

- [ ] **Step 1: Write the failing tests in `server-tests/games.test.ts`** (pool seeded with `seedPool` in `beforeAll`):

```ts
test('a five-round game plays to a summary that adds up', async () => {
  const g = await rpc<Handle>(u, 'start_game', { p_map_slug: 'central', p_settings: S });   // S = {movement:'move',time_limit_s:null,rounds:5}
  expect(g).toMatchObject({ mode: 'classic', status: 'active', challenge_slug: null, settings: S });
  for (let n = 1; n <= 5; n += 1) {
    const r = await rpc<Round>(u, 'get_round', { p_game_id: g.game_id });
    expect(r).toMatchObject({ round_no: n, total_rounds: 5, deadline: null });
    expect(r.target).toEqual({ pano_id: expect.stringMatching(/^mock-/) });
    expect(Object.keys(r.target)).toEqual(['pano_id']);                      // never a position
    const at = positionOf(r.target.pano_id);                                   // the fixture encodes it
    const res = await rpc<Result>(u, 'submit_guess', { p_game_id: g.game_id, p_round_no: n, p_lat: at.lat, p_lng: at.lng });
    expect(res).toMatchObject({ round_no: n, score: 5000, distance_m: 0, finished: n === 5, total_score: 5000 * n });
  }
  const s = await rpc<Summary>(u, 'get_summary', { p_game_id: g.game_id });
  expect(s).toMatchObject({ total_score: 25000, xp_gained: 250, streak: null });
  expect(s.new_badges.map((b) => b.slug).sort()).toEqual(['big_game', 'first_game', 'perfect_round']);
  expect((await rpc<Profile>(u, 'get_profile'))).toMatchObject({ xp: 250, level: 3, games_played: 1, best_score: 25000 });
});
test('a guess 1 km north scores what the TypeScript rules score', …);   // scoreForDistance(haversineM(...), map.scaleM)
test('no guess scores 0 with a null guess and distance', …);
test('the five locations of a game are distinct and inside the map', …);
test('get_round twice returns the same started_at', …);
test('a timed round has deadline = started_at + limit; a guess 3 s late is no guess; 1 s late counts', async () => {
  // postgres moves started_at back by (limit + 3) s, then by (limit + 1) s in a second game
});
test('a repeat of an answered round fails with wrong_round, and a guess after the last with game_finished', …);
test('two submits of the same round at once record one result', async () => {
  // Promise.allSettled of two rpc calls: one fulfilled, one rejected with wrong_round
});
test('get_summary before the end fails with game_not_finished', …);
test("another player's game id fails with unknown_game on every game function", …);   // get_game, get_round, submit_guess, report_bad_location, get_summary
test.each([{rounds:0},{rounds:11},{time_limit_s:9},{time_limit_s:601},{movement:'fly'}])('start_game refuses settings %j', …);  // invalid_settings
test('start_game refuses an unknown map', …);                                    // unknown_map
test('submit_guess refuses a pin more than 1 degree outside the All Auckland bounds, and a latitude without a longitude', …);   // invalid_guess; the round stays open
test('a map with 149 verified locations fails with no_locations', …);
test('report_bad_location swaps the round, keeps the round number, restarts the clock and marks the location stale', async () => {
  // the stale location is gone from list_maps' count and is never dealt in 20 further games on a 160-location map
});
test('my_games lists the caller’s games newest first with status and round', …);
test('a second perfect game awards no badge twice', …);
```

- [ ] **Step 2: Run `npm run test:server -- games`.** Expected: FAIL.
- [ ] **Step 3: Write `20270101000300_games.sql`.** `submit_guess` accepts a guess only inside the All Auckland bounds widened by 1 degree (`invalid_guess` otherwise) and treats both-null as no guess. `report_bad_location` deals one replacement not used in this game and calls `app.refresh_map_counts()`. `get_profile`'s `games_played` and `best_score` now count finished games (`best_score` is the best five-round classic total).
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add solo game functions with XP and badges`).

### Task 4: Challenges, the daily and leaderboards

**Files:**
- Create: `supabase/migrations/20270101000400_shared.sql`, `server-tests/shared.test.ts`

**Interfaces:**
- Consumes: Task 3's `app.create_game`, `app.deal_locations`, `app.finish_game`, `app.own_game`.
- Produces table `app.challenges(id bigint identity pk, slug text unique, creator uuid references app.profiles on delete set null, map_id int, movement text, time_limit_s int, rounds int, location_ids bigint[], daily_date date unique, created_at timestamptz)` and `app.challenge_json(app.challenges, viewer uuid)`.

Rules the tests pin: a slug is 8 characters from `abcdefghjkmnpqrstuvwxyz23456789`. A challenge has five rounds whatever `rounds` says. `start_game` with a challenge slug returns the caller's unfinished game on it if there is one, fails `already_played` if they finished it, and otherwise creates a game with the challenge's locations in order (mode `daily` when `daily_date` is set, else `challenge`). In a challenge game `report_bad_location` replaces the location for that player only. The daily is map `auckland`, `move`, 180 s, created for today's Auckland date by the first caller (two first callers at once get the same one). Finishing a daily sets `daily_streak` to the old value plus 1 when `daily_last` is the day before, to 1 otherwise, then `daily_last`; reaching 7 awards `daily_7`. `create_challenge` fails `rate_limited` after 30 in the caller's last 24 hours. `challenge_results` fails `not_allowed` unless the caller created it or has finished it; for a daily there is no creator. Leaderboards rank each player's best finished classic five-round game on the map and movement, inside the period by `finished_at` (`week` starts Monday 00:00 Auckland time, `day` at midnight Auckland time), ties to the earlier finish; `me` is the caller's rank even outside the top 50.

- [ ] **Step 1: Write the failing tests in `server-tests/shared.test.ts`:**

```ts
test('create_challenge fixes five locations and a slug; two players get the same five in order', …);
test('the creator sees results at once; a player sees them only after finishing; a stranger never', …);   // not_allowed
test('challenge_results ranks by total with round scores, and marks the caller', …);
test('starting a challenge twice resumes the same game, then fails with already_played once finished', …);
test('start_game with an unknown challenge slug fails with unknown_challenge', …);
test('get_daily returns the same challenge to everyone on the same Auckland day: auckland, move, 180 s, 5 rounds', …);
test('two first callers at once create one daily', …);                     // Promise.all, one row in app.challenges
test('the daily is one attempt: my_game shows it and a second start fails', …);
test('daily streak: day 1 -> 1, next day -> 2, a missed day -> back to 1; seven in a row awards daily_7', async () => {
  // postgres back-dates daily_last between finishes; get_profile shows 0 when the last daily is 2 days old
});
test('the 31st challenge in a day fails with rate_limited', …);
test('leaderboard keeps each player’s best game only, sorted, with ranks and me', …);
test('leaderboard ignores unfinished games, 3-round games, other maps, other movements, dailies and challenges', …);
test('leaderboard periods: a game finished 8 days ago is in all, not in week or day', …);   // postgres back-dates finished_at
test('leaderboard refuses an unknown map, movement or period', …);        // unknown_map, invalid_settings
test('me is returned with its true rank when outside the top 50', …);      // 55 players
```

- [ ] **Step 2: Run `npm run test:server -- shared`.** Expected: FAIL.
- [ ] **Step 3: Write `20270101000400_shared.sql`** (extends `start_game`, `report_bad_location` and `app.finish_game` with `create or replace`; adds an index on `app.games (map_id, movement, total_score desc) where mode = 'classic' and status = 'finished' and rounds = 5`).
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add challenge links, the daily challenge and leaderboards`).

### Task 5: Suburb Streak and the guest purge

**Files:**
- Create: `supabase/migrations/20270101000500_streak.sql`, `server-tests/streak.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 4.

Rules the tests pin: `start_streak` creates a `streak` game with one round dealt from locations that have a suburb; each correct answer deals the next (never a location already used in the game); the first wrong answer finishes the game. A guess is correct when `app.suburb_at(guess)` equals the location's `suburb_id`. `submit_guess` on a streak game and `submit_streak_guess` on any other fail with `invalid_settings`. A finished streak game has `streak` = number of correct answers, awards `25 × streak` XP, raises `profiles.best_streak`, and awards `streak_10` at 10. `get_round` on a streak game returns `total_rounds: 0`. `get_summary` works for a finished streak (rounds carry the guesses, score 0). `app.purge_idle_guests() returns int` deletes `auth.users` rows that are anonymous, whose profile's `last_seen_at` is over 90 days old and who have no finished game; pg_cron runs it daily at 15:00 UTC (`create extension if not exists pg_cron with schema pg_catalog`; skip the schedule with a notice if the extension is unavailable).

- [ ] **Step 1: Write the failing tests in `server-tests/streak.test.ts`** (suburbs loaded with `loadSuburbs`):

```ts
test('a right suburb extends the streak and deals a new round; a wrong one ends the game', async () => {
  // round 1: guess the answer itself -> {correct:true, streak:1, finished:false}; actual_suburb.paths has at least one ring of 4+ points
  // round 2: guess in a suburb far away -> {correct:false, streak:1, finished:true, guess_suburb:{name: …}}
  // get_summary: {streak:1, xp_gained:25}; get_profile: best_streak 1
});
test('a pin anywhere inside the same suburb is correct even 1 km from the answer', …);
test('a pin in the harbour within 150 m of the suburb counts as that suburb', …);
test('a pin in the middle of the Gulf is wrong with guess_suburb null', …);
test('ten right answers award streak_10 when the game ends', …);
test('best_streak never goes down', …);
test('submit_guess on a streak game and submit_streak_guess on a classic game fail with invalid_settings', …);
test('a null or out-of-range pin fails with invalid_guess and does not end the streak', …);
test('streak games stay off the leaderboard', …);
test('purge_idle_guests deletes an idle guest with no finished game and keeps the rest', async () => {
  // four users: idle + none (deleted), idle + finished game, active, idle but not anonymous
});
```

- [ ] **Step 2: Run `npm run test:server -- streak`.** Expected: FAIL.
- [ ] **Step 3: Write `20270101000500_streak.sql`.**
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add Suburb Streak and the idle guest purge`).

### Task 6: Client plumbing: server client, `supabaseApi`, `hybridApi`

**Files:**
- Create: `src/lib/onlineTypes.ts`, `src/online/camelize.ts`, `src/online/client.ts`, `src/online/supabaseApi.ts`, `src/api/hybridApi.ts`, tests beside each
- Modify: `src/app/config.ts` and its test (`supabaseAnonKey` becomes `supabasePublishableKey`, read from `VITE_SUPABASE_PUBLISHABLE_KEY`), `.env.example`, `src/lib/types.ts`, `src/api/index.ts`, `src/test/helpers.ts`, `package.json` (dependency `@supabase/supabase-js`)

**Interfaces (produces):**

```ts
// src/lib/types.ts: additions
export type GameMode = 'classic' | 'daily' | 'challenge' | 'streak';
// MapInfo gains            online?: boolean      (true when games on it are saved on the server)
// GameHandle gains         mode?: GameMode; challengeSlug?: string | null
// GameSummary gains        xpGained?: number; newBadges?: Badge[]; streak?: number | null
// GameErrorCode gains      'not_signed_in' | 'invalid_guess' | 'unknown_challenge' | 'already_played' | 'not_allowed'
//                          | 'invalid_nickname' | 'nickname_taken' | 'rate_limited' | 'server_unavailable'

// src/lib/onlineTypes.ts
export type Badge = { slug: string; name: string; description: string };
export type Profile = { id: string; nickname: string; avatar: number; xp: number; level: number; bestStreak: number;
  dailyStreak: number; gamesPlayed: number; bestScore: number; badges: (Badge & { awardedAt: string | null })[];
  isMe: boolean; isAdmin: boolean; createdAt: string };
export type GameListItem = { gameId: string; mapSlug: string; mapName: string; mode: GameMode; status: 'active' | 'finished';
  totalScore: number; roundNo: number; totalRounds: number; createdAt: string; finishedAt: string | null };
export type Period = 'all' | 'week' | 'day';
export type LeaderboardEntry = { rank: number; playerId: string; nickname: string; level: number; totalScore: number;
  finishedAt: string; isMe: boolean };
export type Leaderboard = { entries: LeaderboardEntry[]; me: { rank: number; totalScore: number } | null };
export type ChallengeInfo = { slug: string; map: MapInfo; settings: GameSettings; dailyDate: string | null;
  creatorNickname: string | null; isCreator: boolean; players: number;
  myGame: { gameId: string; status: 'active' | 'finished'; totalScore: number } | null };
export type ChallengeResults = { challenge: ChallengeInfo; entries: { rank: number; playerId: string; nickname: string;
  totalScore: number; roundScores: number[]; finishedAt: string; isMe: boolean }[] };
export type StreakResult = { roundNo: number; correct: boolean; actual: LatLng; guess: LatLng;
  actualSuburb: { id: string; name: string; paths: LatLng[][] }; guessSuburb: { id: string; name: string } | null;
  streak: number; finished: boolean; bestStreak: number };
export type PoolStatus = { suburbs: number; checked: number[]; verifiedByMap: Record<string, number>;
  stale: { id: number; lat: number; lng: number }[] };
export type CheckedRow = { extId: number; lat: number; lng: number; panoId: string | null };

export interface OnlineApi {
  getProfile(id?: string): Promise<Profile>;
  setNickname(nickname: string): Promise<Profile>;
  myGames(limit?: number): Promise<GameListItem[]>;
  leaderboard(mapSlug: string, movement: Movement, period: Period): Promise<Leaderboard>;
  getDaily(): Promise<ChallengeInfo>;
  createChallenge(mapSlug: string, settings: GameSettings): Promise<ChallengeInfo>;
  getChallenge(slug: string): Promise<ChallengeInfo>;
  challengeResults(slug: string): Promise<ChallengeResults>;
  startStreak(mapSlug: string): Promise<GameHandle>;
  submitStreakGuess(gameId: string, roundNo: number, guess: LatLng): Promise<StreakResult>;
  claimAdmin(code: string): Promise<void>;
  adminStatus(): Promise<PoolStatus>;
  adminLoadSuburbs(features: unknown[]): Promise<number>;
  adminSaveChecked(rows: CheckedRow[]): Promise<number>;
  adminRecheck(rows: { id: number; panoId: string | null }[]): Promise<number>;
}

// src/online/camelize.ts
export function camelize<T>(value: unknown): T;       // deep snake_case -> camelCase on object keys; arrays and scalars pass through
export function snakeize(value: unknown): unknown;    // the reverse, for arguments that are objects (settings, rows)

// src/online/client.ts
export type RpcClient = { rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> };
export type AuthLike = { auth: { getSession(): Promise<{ data: { session: unknown | null } }>;
  signInAnonymously(): Promise<{ error: { message: string } | null }> };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> };
export function createRpcClient(supabase: AuthLike): RpcClient;
export function createSupabase(url: string, publishableKey: string): AuthLike;   // the only import of @supabase/supabase-js

// src/online/supabaseApi.ts
export function createSupabaseApi(client: RpcClient): GameApi & OnlineApi;

// src/api/hybridApi.ts
export function createHybridApi(deps: { server: GameApi; local: GameApi; now?: () => number }): GameApi;

// src/api/index.ts
export const api: GameApi;                   // hybrid when config.backend === 'supabase', else local
export const online: OnlineApi | null;       // null when config.backend === 'local'

// src/test/helpers.ts
export function fakeOnline(overrides?: Partial<OnlineApi>): OnlineApi;   // every method rejects unless supplied
```

Behaviour:
- `createRpcClient().rpc`: before the first call it makes sure there is a session (`getSession`, else `signInAnonymously`), once, even when several calls start together; a failed sign-in is retried on the next call. It returns `camelize(data)`. An error whose message is one of the known codes becomes `GameError(code)`. Anything else (a thrown fetch error, a sign-in error, an unknown message, a paused-project response) becomes `GameError('server_unavailable')`.
- `createSupabaseApi`: one method per RPC in the contract, arguments named as in the contract, objects passed through `snakeize`. `submitGuess(id, n, null)` sends `p_lat: null, p_lng: null`.
- `createHybridApi`: a game id that is a UUID belongs to the server; any other id to `local`. `listMaps` takes the server list; each of `local`'s maps is returned as the server's entry when that is `online: true`, otherwise as `local`'s own with `online: false`; when the server call fails with `server_unavailable` it returns `local`'s list with `online: false`. `startGame` with a challenge slug goes to the server only. Otherwise it tries the server and, on `server_unavailable`, `no_locations` or `unknown_map`, starts the game on `local`; after a `server_unavailable` it goes straight to `local` for the next 60 s. Every other error passes through.

- [ ] **Step 1: Write the failing tests** (`client.test.ts`, `supabaseApi.test.ts`, `camelize.test.ts`, `hybridApi.test.ts`, `config.test.ts`):

```ts
// client
test('signs in once before the first call, even when three calls start together', …);      // signInAnonymously called once
test('uses the stored session without signing in again', …);
test('a failed sign-in rejects with server_unavailable and is tried again on the next call', …);
test.each(['unknown_game', 'already_played', 'nickname_taken'])('an error with message %s becomes that GameError', …);
test('a fetch that throws, and an error with an unknown message, become server_unavailable', …);
test('the result comes back in camelCase', …);                                              // {game_id, map:{scale_m}} -> {gameId, map:{scaleM}}
// supabaseApi
test('startGame sends p_map_slug, p_settings in snake_case and p_challenge_slug', …);
test('submitGuess with no guess sends null latitude and longitude', …);
test('getRound returns a target of {panoId}', …);
test('every OnlineApi method calls the RPC of the contract with its argument names', …);    // a table of [method, args, fn, rpcArgs]
// hybrid
test('a UUID game id goes to the server and a short id to the local backend, for all five game methods', …);
test('listMaps marks maps the server has online and fills the rest from the local backend', …);
test('listMaps falls back to the local list when the server is unavailable', …);
test.each(['server_unavailable', 'no_locations', 'unknown_map'])('startGame falls back to local on %s', …);
test('startGame passes invalid_settings through without falling back', …);
test('after server_unavailable, the next start within 60 s does not call the server; after 60 s it does', …);
test('startGame with a challenge slug never falls back', …);
// config
test('backend is supabase only with VITE_BACKEND=supabase, a URL and a publishable key', …);
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL on the new files.
- [ ] **Step 3: Implement.** `createSupabase` uses `createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })`.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the server client, supabaseApi and hybridApi`).

### Task 7: App shell: online state, routes, navigation, workflows

**Files:**
- Create: `src/online/OnlineProvider.tsx`, `src/online/OnlineNotice.tsx`, `src/online/RequireOnline.tsx` (tests beside each), stub pages `src/features/daily/DailyPage.tsx`, `src/features/challenge/ChallengePage.tsx`, `src/features/streak/StreakPage.tsx`, `src/features/leaderboards/LeaderboardsPage.tsx`, `src/features/profile/ProfilePage.tsx`, `src/features/admin/PoolPage.tsx`, `deploy/site.env`, `.github/workflows/keepalive.yml`
- Modify: `src/main.tsx`, `src/app/routes.tsx`, `src/app/AppLayout.tsx`, `src/app/App.test.tsx`, `.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: Task 6's `online`, `OnlineApi`, `Profile`, `fakeOnline`.
- Produces:

```ts
// src/online/OnlineProvider.tsx
export type OnlineState =
  | { status: 'off' }                                   // no server configured
  | { status: 'connecting' }
  | { status: 'online'; api: OnlineApi; profile: Profile }
  | { status: 'offline' };                              // configured but unreachable
export function OnlineProvider(props: { api: OnlineApi | null; children: ReactNode }): JSX.Element;
export function useOnline(): OnlineState & { retry(): void; setProfile(profile: Profile): void; refreshProfile(): void };
// src/online/RequireOnline.tsx: renders children(api, profile) when online; a "Connecting…" status while connecting;
// otherwise a panel (data-testid="online-required") saying the feature needs the game server, with a Try again button
// (status offline) or without one (status off), and a link to /play.
export function RequireOnline(props: { children: (api: OnlineApi, profile: Profile) => ReactNode }): JSX.Element;
```

- Routes added inside `AppLayout`, each exporting a named page component from the file above and showing only an `<h1>` and "Coming soon" for now: `/daily` (title "Daily challenge"), `/c/:slug` ("Challenge"), `/streak` ("Suburb Streak"), `/leaderboards` ("Leaderboards"), `/profile/:id?` ("Profile"), `/admin/pool` ("Location pool"). Later tasks replace the page files and do not touch `routes.tsx`.
- Navigation in `AppLayout`: Play, Daily, Streak, Leaderboards, then the player's nickname linking to `/profile` (`data-testid="nav-profile"`; shown only when online). Below 640 px the links move into a menu opened by a button labelled "Menu" (`aria-expanded`, closes on navigation and on Escape). `OnlineNotice` (`data-testid="offline-notice"`) sits under the header when the status is `offline`: "Online features are unavailable right now. You can still play: those games stay in this browser." with a Try again button.
- `OnlineProvider` with an api: starts `connecting`, calls `getProfile()`; success gives `online`, `GameError('server_unavailable')` or any other failure gives `offline`; `retry()` tries again.
- `deploy/site.env`: lines `VITE_BACKEND=local`, `VITE_SUPABASE_URL=`, `VITE_SUPABASE_PUBLISHABLE_KEY=` (the release fills them in; they are public values). `deploy.yml`: triggered by `workflow_run` of workflow `CI` completing on `main` with conclusion `success`, and by `workflow_dispatch`; checks out `github.event.workflow_run.head_sha || github.sha`; loads `deploy/site.env` into the environment before the build. `keepalive.yml`: daily at 18:17 UTC and on `workflow_dispatch`; reads `deploy/site.env`; when the URL is set, `curl --fail` a POST to `$VITE_SUPABASE_URL/rest/v1/rpc/ping` with the `apikey` header; otherwise exits 0.

- [ ] **Step 1: Write the failing tests:**

```ts
test('with no api the status is off and nothing is fetched', …);
test('the status goes connecting, then online with the profile', …);
test('a failing getProfile gives offline; retry() connects', …);
test('RequireOnline shows its children online, the panel offline with Try again, and the panel without the button when off', …);
test('the offline notice shows only when offline', …);
test('the nickname link shows when online and goes to /profile', …);
test.each(['/daily', '/c/abcd2345', '/streak', '/leaderboards', '/profile', '/profile/some-id', '/admin/pool'])('%s opens a page with its own title', …);
test('the menu button opens and closes the links on a narrow screen, and Escape closes it', …);
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Build with `VITE_MAPS_PROVIDER=mock`, serve, and take Playwright screenshots of the header at 1280 px and 390 px (menu closed and open) to check the layout.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS (the Phase 1 end-to-end tests still pass with the new navigation).
- [ ] **Step 5: Commit** (`add online state, feature routes, navigation and gated deploy`).

### Task 8: Game screen for server games, and Phase 1 follow-ups

**Files:**
- Modify: `src/game/useSoloGame.ts`, `src/game/Summary.tsx`, `src/game/RoundResult.tsx`, `src/game/GameScreen.tsx`, `src/game/GameErrorNotice.tsx`, `src/features/play/PlayPage.tsx`, `src/features/play/useStartGame.ts`, and their tests

**Interfaces:**
- Consumes: `GameHandle.mode`, `GameSummary.xpGained`, `newBadges`, `MapInfo.online`, `useOnline()`.
- Produces: `useStartGame().start(mapSlug, settings, challengeSlug?)`; `PlayPage` reads initial map and settings from router state `{ mapSlug?: string; settings?: GameSettings }`.

- [ ] **Step 1: Write the failing tests:**

```ts
test('server_unavailable during a game shows "The game server can’t be reached. Your game is saved: reload the page to carry on."', …);
test('unknown_game on a UUID id says the game belongs to another player or browser', …);
test('the summary shows XP gained and each new badge by name', …);                 // data-testid="summary-xp", "summary-badge"
test('the summary of a local game shows neither', …);
test('the result screen has a Leave game link to /play', …);                       // data-testid="result-leave"
test('Change map opens the picker with the finished game’s map and settings chosen', …);
test('the picker notes under a map that is not online: "Not on the leaderboards yet. This game stays in this browser."', …);   // only when useOnline().status === 'online'
test('a start that resolves after the player has left the page does not navigate', …);
test('a timed-out submit in a second tab shows "This round was answered in another tab" with a Continue button and fetches no round until it is pressed', …);
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.** The last test is the deferred finding at `src/game/useSoloGame.ts:95`: after `wrong_round` from a submit made because the clock ran out, show the continue state instead of loading the next round.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`show server results on the game screen and fix leave, change map and second-tab timing`).

### Task 9: Daily challenge and challenge links

**Files:**
- Replace: `src/features/daily/DailyPage.tsx`, `src/features/challenge/ChallengePage.tsx`
- Create: `src/features/challenge/ResultsBoard.tsx`, `src/features/challenge/ChallengeButton.tsx`, `src/features/challenge/shareLink.ts`, tests beside each
- Modify: `src/features/play/PlayPage.tsx` (adds `ChallengeButton`), `src/game/Summary.tsx` (for `mode` `daily` or `challenge`: a "See how everyone did" link to `/daily` or `/c/<slug>` replaces Play again; `data-testid="summary-results"`)

**Interfaces:**
- Consumes: `OnlineApi.getDaily`, `createChallenge`, `getChallenge`, `challengeResults`; `useStartGame().start(mapSlug, settings, challengeSlug)`; `RequireOnline`.
- Produces: `shareLink(slug: string): string` (the page's address up to and including `#`, then `/c/<slug>`).

Behaviour: `/daily` shows today's Auckland date, the map and settings, the player's daily streak, and either a "Play today’s daily" button (`data-testid="daily-play"`), "Carry on" when `myGame.status` is `active`, or the player's score with the results board when finished. `/c/:slug` shows who set the challenge, map and settings, the number of players, the same three states (`data-testid="challenge-play"`), and to the creator a "Copy link" button (`data-testid="challenge-copy"`, with the link also shown in a read-only field for browsers that refuse the clipboard). `unknown_challenge` shows "That challenge link doesn’t lead anywhere." `ChallengeButton` on the play picker ("Challenge a friend", `data-testid="challenge-create"`, shown only when online and the chosen map is online) creates a challenge from the chosen map and settings and opens `/c/<slug>`; `rate_limited` says "That’s enough challenges for today. Try again tomorrow." `ResultsBoard` (`data-testid="results-board"`) is a table of rank, nickname (linked to `/profile/<id>`), each round's score and the total, with the caller's row marked.

- [ ] **Step 1: Write the failing tests** for each state above (one test per state and per error message, using `fakeOnline`).
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1280 px and 390 px.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the daily challenge and challenge link pages`).

### Task 10: Profile page

**Files:**
- Replace: `src/features/profile/ProfilePage.tsx`
- Create: `src/features/profile/NicknameForm.tsx`, `src/features/profile/BadgeGrid.tsx`, `src/features/profile/GameList.tsx`, `src/features/profile/level.ts`, tests beside each

**Interfaces:**
- Consumes: `OnlineApi.getProfile`, `setNickname`, `myGames`; `useOnline().setProfile`.
- Produces: `xpForLevel(level: number): number` (`50 × (level − 1)²`) and `levelProgress(xp: number): { level: number; into: number; span: number }`.

Behaviour: `/profile` shows the caller: nickname, level with a progress bar to the next level, XP, games played, best score, best suburb streak, daily streak, all seven badges (earned ones with their date, the rest dimmed with how to earn them), and their last 20 games (`data-testid="game-list"`): an active game links to `/game/<id>` as "Carry on", a finished one to the same address as its summary. The caller can change their nickname (`data-testid="nickname-input"`, `nickname-save`): `invalid_nickname` says "Use 3 to 20 letters, numbers and single spaces."; `nickname_taken` says "Someone already has that name."; success updates the header at once. A note says a guest's progress lives in this browser. `/profile/:id` shows another player without the form and the game list; `not_allowed` shows "No player at that address."

- [ ] **Step 1: Write the failing tests** (one per behaviour and message; `levelProgress(0)` is `{level:1, into:0, span:50}`, `levelProgress(250)` is `{level:3, into:50, span:250}`).
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1280 px and 390 px.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the profile page`).

### Task 11: Leaderboards page

**Files:**
- Replace: `src/features/leaderboards/LeaderboardsPage.tsx`; create tests beside it

**Interfaces:**
- Consumes: `OnlineApi.leaderboard`, `useApi().listMaps`, `RequireOnline`.

Behaviour: a map select (online maps only, default `auckland`), a movement control (Moving, No moving, Fixed view) and a period control (All time, This week, Today); the choices are kept in the address's search parameters (`map`, `move`, `period`). A table (`data-testid="leaderboard"`) of rank, nickname linked to the profile, level and score, the caller's row marked; when the caller is ranked outside the list, a line "You’re #N with S." An empty board says "No scores here yet. Be the first." A failed load shows an alert with Try again. Changing a control while a load is in flight never shows the older answer.

- [ ] **Step 1: Write the failing tests** (one per behaviour, including the late-answer case with two `deferred` loads resolved out of order).
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1280 px and 390 px.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the leaderboards page`).

### Task 16: Candidate pool file

**Files:**
- Create: `scripts/data/build_candidates.py`, `public/data/candidates.json`, `src/data/candidatesFile.test.ts`
- Modify: `scripts/data/README.md`, `data/geo/README.md`

**Interfaces:**
- Consumes: `scripts/data/fetch_overture.py`, and from `scripts/data/build_seeds.py` the rules for which roads are public streets (import them; do not copy them).
- Produces `public/data/candidates.json`: `{"release": "<Overture release>", "points": [[lat, lng], …]}`, six decimals, one line. A candidate's `ext_id` is its index in `points` plus 1.

Rules: about 20,000 points sampled along public road centrelines inside the All Auckland bounds, at least 60 m apart; at least 1,500 inside each of the eight official maps where the map's roads allow it (report any map that falls short); the rest spread in proportion to road length. Order matters: the list is dealt round-robin across the eight maps (a point counts for the first map in spec order that still needs it), so that any prefix of 8 × n points holds about n points of each map. The same inputs give the same file.

- [ ] **Step 1: Write the failing test `src/data/candidatesFile.test.ts`:** between 18,000 and 22,000 points; every point inside the All Auckland bounds; no two points of the first 2,000 within 60 m; each official map has at least 1,500 (or the shortfall recorded in `data/geo/README.md` for that map); the first 1,600 points include at least 150 inside each official map; the file is under 700 kB.
- [ ] **Step 2: Run `npm test -- candidatesFile`.** Expected: FAIL, file missing.
- [ ] **Step 3: Write the script and run it** as `scripts/data/README.md` describes for the seeds (Python environment and downloads outside the repository).
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS, and `dist/data/candidates.json` exists.
- [ ] **Step 5: Commit** (`add the road-sampled candidate pool`).

### Task 12: Owner-only location pool page

**Files:**
- Replace: `src/features/admin/PoolPage.tsx`
- Create: `src/features/admin/usePoolRun.ts`, `src/features/admin/poolQueue.ts`, `src/pano/verify.ts`, tests beside each
- Modify: `src/pano/lookup.ts` (`lookupPanorama` takes `radiusM` in its options, default `SEED_RESOLVE_RADIUS_M`), `src/pano/index.tsx` (exports `createVerifier`)

**Interfaces:**
- Consumes: `OnlineApi.claimAdmin`, `adminStatus`, `adminLoadSuburbs`, `adminSaveChecked`, `adminRecheck`; `public/data/candidates.json`; `data/geo/suburbs.geojson` (imported with `?url`, fetched only on this page).
- Produces:

```ts
// src/pano/verify.ts
export const POOL_VERIFY_RADIUS_M = 25;
/** Resolves to a function that returns the official panorama ID at a point, or null when there is none.
 *  It rejects with PanoError('provider_down') when Street View itself is failing. */
export function createVerifier(): Promise<(point: LatLng) => Promise<string | null>>;
// Google provider: the Phase 1 loader, one StreetViewService, lookupPanorama with radiusM 25.
// Mock provider: 'mock-<lat>,<lng>' with six decimals; null when round(lat × 1e6) is divisible by 10.

// src/features/admin/poolQueue.ts
export type Candidate = { extId: number; lat: number; lng: number };
/** Candidates not yet checked, in file order. */
export function pendingCandidates(points: [number, number][], checked: number[]): Candidate[];
```

Behaviour: `/admin/pool` needs the server (`RequireOnline`). A player who is not an admin sees a field for the owner's code (`data-testid="admin-code"`) and a Claim button; a wrong code says "That code isn’t right, or it has been used." An admin sees: suburbs loaded (n of 284) with a "Load suburbs" button while fewer than 284 (posts the GeoJSON features in batches of 40); a table of the eight maps with verified counts against 150 (`data-testid="pool-map-<slug>"`); candidates checked of total; stale locations waiting; and a Start button (`data-testid="pool-start"`) that becomes Pause. A run takes pending candidates in order, checks four at a time, saves every 50 results with `adminSaveChecked` (verified with the panorama ID, rejected with null), updates the counts from what it saved, and first re-checks any stale locations with `adminRecheck`. A `provider_down` from the verifier or a failed save stops the run with the error shown and Start offered again; nothing checked but unsaved is lost beyond the current batch, because the next run starts from `adminStatus().checked`. The page says, before starting, that the tab must stay open and that checking is free of Google charges. No panorama is created on this page.

- [ ] **Step 1: Write the failing tests:**

```ts
test('pendingCandidates skips checked ids and keeps file order', …);
test('the mock verifier returns an id for most points and null for a latitude whose sixth decimal is 0', …);
test('lookupPanorama passes radiusM to the request', …);
test('a non-admin sees the code form; a right code shows the pool; a wrong one shows the message', …);
test('Load suburbs posts 284 features in batches of 40', …);
test('a run checks pending candidates four at a time and saves in batches of 50 with ids and nulls', …);
test('Pause stops after the current lookups and saves what it has', …);
test('provider_down stops the run, shows "Street View isn’t answering. Try again later.", and saves nothing unverified as rejected', …);
test('a failed save stops the run and a restart re-reads adminStatus', …);
test('stale locations are re-checked first', …);
test('the counts update as batches are saved and a map shows "online" at 150', …);
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1280 px and 390 px.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the owner-only location pool page`).

### Task 13: Suburb Streak screens

**Files:**
- Replace: `src/features/streak/StreakPage.tsx`
- Create: `src/game/streak/useStreakGame.ts`, `src/game/streak/streakMachine.ts`, `src/game/streak/StreakResult.tsx`, `src/game/streak/StreakSummary.tsx`, tests beside each
- Modify: `src/lib/types.ts` (`ResultMapProps` gains `areas?: { paths: LatLng[][]; color?: string }[]`), `src/map/GoogleMap.tsx`, `src/map/MockMap.tsx` (draw `areas` as filled outlines under the markers; the mock draws an SVG polygon with `data-testid="map-area"`), `src/game/GameScreen.tsx` (a game whose `mode` is `streak` is played by the streak hook and panels; the panorama, guess map and result map are the same mounted objects)

**Interfaces:**
- Consumes: `OnlineApi.startStreak`, `submitStreakGuess`; `GameApi.getGame`, `getRound`, `reportBadLocation`, `getSummary`; `StreakResult`.

Behaviour: `/streak` explains the rule in two sentences, shows the player's best streak, offers the online maps (default All Auckland) and a Start button (`data-testid="streak-start"`) that opens `/game/<id>`. In a streak game the HUD shows "Streak N" (`data-testid="hud-streak"`) instead of the round count and score; there is no timer; the guess button is disabled until a pin is placed. After a guess the result panel (`data-testid="streak-result"`) says "Yes, <suburb>." or "No. That was <actual suburb>. Your pin is in <guess suburb>." (or "Your pin isn’t in any suburb."), and the result map shows the answer, the pin and the actual suburb's outline. A right answer offers "Next street"; a wrong one shows the final streak, whether it is a new best, XP gained and new badges from `getSummary`, with "Play again" (`data-testid="streak-again"`) and a link to `/streak`. Reloading a finished streak game shows the same ending from `getSummary`. Dead panoramas are swapped as in a classic game. Space and Enter press the main button, as in Phase 1.

- [ ] **Step 1: Write the failing tests** (reducer tests for `streakMachine`; screen tests for each sentence above with `fakeApi` and `fakeOnline`; map tests that `areas` draw one shape per entry in both providers).
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots of a right answer and the ending at 1280 px and 390 px.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add Suburb Streak`).

### Task 14: End-to-end tests on the local stack

**Files:**
- Create: `playwright.server.config.ts`, `e2e-server/global-setup.ts`, `e2e-server/helpers.ts`, `e2e-server/solo.spec.ts`, `e2e-server/shared.spec.ts`, `e2e-server/streak.spec.ts`, `e2e-server/offline.spec.ts`, `e2e-server/admin.spec.ts`
- Modify: `package.json` (script `test:e2e:server`), `.github/workflows/ci.yml` (the `server` job also runs it), `playwright.config.ts` (its build sets `VITE_BACKEND: 'local'`)

**Interfaces:**
- Consumes: `server-tests/fixtures.ts` (`makeAdmin`, `loadSuburbs`, `seedPool`, `resetPool`), `.env.stack`.

The build under test has `VITE_BACKEND=supabase`, `VITE_MAPS_PROVIDER=mock`, and the local stack's `API_URL` and `ANON_KEY`. Global setup resets and seeds the pool (160 a map, but only 10 inside `waiheke`; suburbs loaded). A test finds a round's answer from the mock panorama's `data-target`, which holds `{"panoId":"mock-<lat>,<lng>"}`. Desktop and phone projects, as in `playwright.config.ts`.

- [ ] **Step 1: Write the specs:**

```text
solo:    play now -> a server game (UUID in the address) -> five perfect rounds -> summary shows 25,000, XP and three badges
         -> Leaderboards shows the nickname with 25,000 -> Profile shows level 3 and the game in the list
         reload mid-game resumes the same round
shared:  player A creates a challenge from the picker and copies the link; player B (a second browser context) opens it,
         plays, sees the board with one row; A plays; both rows show, ranked
         the daily: play once, then /daily shows the score and the board and no play button
streak:  start, pin the answer (right, "Yes, …"), then pin far away (ending shows streak 1)
offline: with every request to the stack aborted, the site shows the offline notice, and play now runs a full local game
         a map below 150 (`waiheke`) starts a local game and the picker shows the note
admin:   a non-admin sees the code form; after claiming a code inserted by setup, Start checks a pool file of 40 points
         (the route for data/candidates.json is fulfilled with a small fixture) and the counts rise
```

- [ ] **Step 2: Run `npm run stack:up && npm run test:e2e:server -- --trace off`.** Expected: PASS on both projects. Look at the screenshots it saves of each new page.
- [ ] **Step 3: Run the whole gate:** `npm run lint && npm test && npm run build && npm run test:server && npm run test:e2e -- --trace off`. Expected: PASS.
- [ ] **Step 4: Commit** (`add end-to-end tests against the local server`).

### Task 15: Owner guide

**Files:**
- Modify: `README.md`, `docs/superpowers/HANDOFF.md`

- [ ] **Step 1: Update `README.md`:** what the server adds; the two settings the owner changes in the Supabase dashboard (Authentication > Sign In / Providers: allow anonymous sign-ins; Authentication > Rate Limits: anonymous sign-ins per hour to 300); how to fill the location pool (open `/#/admin/pool`, enter the one-time code, Load suburbs, Start, leave the tab open; about an hour; free); that the site falls back to browser-only games when the server sleeps and how to wake it (Restore in the dashboard); the new checks (`npm run stack:up`, `npm run test:server`, `npm run test:e2e:server`, Docker needed); the live checklist for Phase 2 (a game appears on the leaderboard, the daily can be played once, a challenge link opens in another browser, Suburb Streak names suburbs correctly, the offline notice never shows on a normal visit). "How publishing works" now says the site is published only after CI passes.
- [ ] **Step 2: Update `docs/superpowers/HANDOFF.md`:** status, rulings, deferred findings.
- [ ] **Step 3: Commit** (`document the server, the pool page and the Phase 2 checks`).

## Release

Done by the controller after the whole-branch review, not by a task agent:

1. Ask the owner in one line to confirm pausing the Supabase project `wardrobe`. Only then pause it and create the project `pinpoint-akl` in `ap-southeast-2`.
2. Apply the five migrations in order; run the security and performance advisors and fix what they raise; smoke-check read-only (`list_maps` shape, grants, RLS).
3. Fill `deploy/site.env` with the project URL and publishable key, set `VITE_BACKEND=supabase`, push.
4. Insert a one-time admin code (hash only) that expires in 14 days and give the code to the owner.
5. Tell the owner what only they can do: allow anonymous sign-ins and raise the limit, open the pool page and run it, then play through the live checklist.

## Rulings made while planning

- **"Keep my progress" (Google sign-in link) moves to Phase 4.** It needs an OAuth client the owner must create, and cannot be tested from the build machine. Guests are enough for every Phase 2 feature.
- **Candidates ship as a static file and the owner's browser sends checked results to the server**, instead of loading 20,000 rows into the database first. The build machine cannot reach Supabase hosts, and the result is the same: the server holds only checked locations, and panorama IDs never enter the repository.
- **Suburb polygons reach the server through the same page** ("Load suburbs"), for the same reason.
- **Admin rights come from a one-time code** typed on the pool page, because the owner is a guest account like everyone else.
- **A dead panorama in a challenge is replaced for that player only.** The spec does not say; the alternative (changing the challenge for everyone) would alter scores already posted.
- **Leaderboards count five-round classic games only**, so a ten-round game cannot outscore everyone.
- **A Suburb Streak game awards 25 XP per correct suburb**, since it has no point total.
- **Unreachable server:** solo play falls back to the browser for new games for 60 seconds at a time; maps the server cannot serve yet are always played in the browser, with a note.
