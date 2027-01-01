# Phase 1: Solo Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed website where a guest plays a complete five-round solo game on any of eight Auckland maps, with movement and timer settings, entirely in the browser.

**Architecture:** A static Vite + React single-page app with hash routing. Solo screens talk only to a `GameApi` interface, implemented in this phase by an in-browser `localApi` over a bundled seed set. Panorama and map components sit behind a provider seam with Google and mock implementations, so every test runs on mocks.

**Tech Stack:** Node 22, Vite, React, TypeScript (strict), Tailwind CSS v4, Zustand, React Router (hash router), `@googlemaps/js-api-loader`, Vitest + Testing Library, Playwright, GitHub Actions, GitHub Pages.

**Spec:** `docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md`

## Global Constraints

- Original branding only. No other game's name, art or layout in UI, copy, code, comments or commit messages.
- TypeScript `strict: true`. No `any` in exported signatures.
- Hash routing; Vite `base: './'`.
- No secrets committed. `VITE_GOOGLE_MAPS_API_KEY` comes from the environment only.
- Components reach the backend only through `useApi()`. `localStorage` is touched only inside `src/api/localApi.ts`.
- Provider choice comes only from `config.mapsProvider`. No component imports a Google or mock implementation directly except the selectors in `src/pano/index.tsx` and `src/map/index.tsx`.
- Distance uses Earth radius `6371008.8` m. Score is `round(5000 × e^(−10 × max(0, d − 15) ÷ scale))`.
- The `data-testid` values named in this plan are a contract with the end-to-end tests. Do not rename them.
- Every interactive control is keyboard-operable with a visible focus ring. Copy is NZ English.
- Each task ends with `npm run lint && npm test && npm run build` passing, then a commit.

## Review Focus

1. **A seed point with no panorama nearby.** The player never sees a dead round: the game swaps in another location. Pinned in Task 4 (`reportBadLocation`) and Task 8 (screen recovers).
2. **Refresh or return mid-round with a timer running.** The timer continues from the original start, and a round whose deadline has passed resolves as timed out at once. Pinned in Task 4 and Task 8.
3. **Broken browser storage** (corrupt JSON, `setItem` throwing in private mode or when full). A game still starts and plays from memory. Pinned in Task 4.
4. **Duplicate submit** (double-click, Space plus click). Exactly one guess is recorded and nothing crashes. Pinned in Task 4 and Task 8.
5. **A game link this browser has never seen** (shared URL, cleared storage). A clear "game not found" screen with a way home. Pinned in Task 8.
6. **Phone portrait with touch.** A tap places the pin and the Guess button is on screen afterwards. Pinned in Task 9.
7. **Google offers a photo sphere, an indoor panorama or a dead-end image for a location.** It is rejected and the round moves to another location. Pinned in Task 11.

## File Map

| Path | Responsibility | Task |
|---|---|---|
| `package.json`, `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `index.html`, `.gitignore`, `.env.example` | Tooling | 1 |
| `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` | CI and Pages deploy | 1, 9 |
| `src/main.tsx`, `src/app/App.tsx`, `src/app/routes.tsx` | App shell and route table | 1 |
| `src/app/config.ts` | Environment parsing | 1 |
| `src/lib/types.ts` | Shared contract types and `GameError` | 1 |
| `src/api/context.tsx` | `ApiProvider`, `useApi` | 1 |
| `src/api/index.ts` | Backend selection (placeholder in Task 1, real in Task 4) | 1, 4 |
| `src/lib/geo.ts`, `scoring.ts`, `rng.ts`, `format.ts`, `scoring.fixtures.json` | Core rules | 2 |
| `src/data/maps.ts`, `src/data/seedLocations.ts` | Official maps and seed set | 3 |
| `src/api/localApi.ts` | In-browser backend | 4 |
| `src/pano/*` | Panorama seam: selector, Google, mock, options, loader | 5 |
| `src/map/*` | Map seam: selector, Google, mock, projection | 6 |
| `src/ui/*`, `src/features/home/*`, `src/features/play/*` | Visual identity, home, play picker | 7 |
| `src/game/*` | Solo state machine, hook, game screen, result, summary | 8 |
| `playwright.config.ts`, `e2e/*`, `README.md` | End-to-end tests and setup guide | 9 |
| `scripts/data/*`, `data/geo/*` | Data pipeline: road-sampled seeds and suburb polygons | 10 |
| `src/pano/lookup.ts` | Panorama lookup rules (official imagery only, retries) | 11 |
| `src/features/about/*` | About and credits page | 12 |

## Execution Order

Task 1 first. Then three tracks in parallel, each in its own worktree and touching only its own files: **Track A** Tasks 2 → 3 → 4, **Track B** Tasks 5 → 6, **Track C** Task 7. Then Tasks 10, 11 and 12, added after the research recorded in the spec's "Platform rules", again in parallel worktrees. Then Task 8 and Task 13 (corrections to Task 10's sampling rules found in its review) in parallel. Then Task 14 (follow-ups from the game screen's review). Task 9 last.

---

### Task 1: Scaffold and contracts

**Files:**
- Create: everything in the File Map marked Task 1
- Test: `src/app/config.test.ts`, `src/app/App.test.tsx`

**Interfaces:**
- Produces: `src/lib/types.ts` exporting every type in the spec's "Client architecture" section verbatim (`LatLng`, `Bounds`, `Movement`, `PanoTarget`, `PanoViewProps`, `GuessMapProps`, `ResultMapProps`, `GameSettings`, `MapInfo`, `GameHandle`, `RoundInfo`, `GuessResult`, `GameSummary`, `GameApi`), plus:

```ts
export type GameErrorCode = 'unknown_map' | 'unknown_game' | 'invalid_settings' | 'wrong_round'
  | 'game_finished' | 'game_not_finished' | 'no_locations';
export class GameError extends Error { constructor(public code: GameErrorCode, message?: string) }
export const DEFAULT_SETTINGS: GameSettings = { movement: 'move', timeLimitS: null, rounds: 5 };
// 'not_found': no panorama for this target. 'provider_down': key, quota or network failure.
export class PanoError extends Error { constructor(public kind: 'not_found' | 'provider_down', message?: string) }
```

- Produces: `src/app/config.ts`

```ts
export type AppConfig = { mapsProvider: 'google' | 'mock'; backend: 'local' | 'supabase';
  googleMapsApiKey: string | null; supabaseUrl: string | null; supabaseAnonKey: string | null };
export function readConfig(env: Record<string, string | undefined>): AppConfig;
export const config: AppConfig; // readConfig(import.meta.env)
```

- Produces: `src/api/context.tsx` exporting `ApiProvider({ api, children })` and `useApi(): GameApi` (throws if no provider).
- Produces: `src/api/index.ts` exporting `api: GameApi`, a placeholder whose every method rejects with `new GameError('unknown_game', 'backend not wired yet')`. Task 4 replaces its body. `src/main.tsx` renders `<ApiProvider api={api}>` around the app.
- Produces: `src/app/routes.tsx` with routes `/`, `/play`, `/game/:gameId` and a not-found route, each rendering a placeholder component that later tasks replace in place: `src/features/home/HomePage.tsx`, `src/features/play/PlayPage.tsx`, `src/game/GameScreen.tsx`.
- Produces: npm scripts `dev`, `build`, `preview`, `lint`, `test` (Vitest, jsdom, run once), `test:e2e`.

- [ ] **Step 1: Scaffold.** The repo already holds `README.md` and `docs/`; keep both. Generate the Vite `react-ts` template in a temporary directory and copy it in (the generator prompts when run in a non-empty directory), then add Tailwind v4 (`@tailwindcss/vite`), React Router, Zustand, `@googlemaps/js-api-loader`, `@types/google.maps`, Vitest, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, jsdom, ESLint. Set `base: './'`.
- [ ] **Step 2: Write the failing config tests** in `src/app/config.test.ts`:

```ts
expect(readConfig({})).toEqual({ mapsProvider: 'mock', backend: 'local',
  googleMapsApiKey: null, supabaseUrl: null, supabaseAnonKey: null });
expect(readConfig({ VITE_GOOGLE_MAPS_API_KEY: 'k' }).mapsProvider).toBe('google');
expect(readConfig({ VITE_MAPS_PROVIDER: 'google' }).mapsProvider).toBe('mock');           // no key
expect(readConfig({ VITE_MAPS_PROVIDER: 'mock', VITE_GOOGLE_MAPS_API_KEY: 'k' }).mapsProvider).toBe('mock');
expect(readConfig({ VITE_BACKEND: 'supabase' }).backend).toBe('local');                   // no url or key
expect(readConfig({ VITE_BACKEND: 'supabase', VITE_SUPABASE_URL: 'u', VITE_SUPABASE_ANON_KEY: 'a' }).backend).toBe('supabase');
expect(readConfig({ VITE_GOOGLE_MAPS_API_KEY: '  ' }).googleMapsApiKey).toBeNull();       // blank is absent
```

- [ ] **Step 3: Run** `npm test`. Expected: FAIL, `readConfig` not defined.
- [ ] **Step 4: Implement** `types.ts`, `config.ts`, `context.tsx`, the router and placeholders.
- [ ] **Step 5: Write `App.test.tsx`:** rendering the app at `#/` shows the home placeholder; at `#/nope` shows text matching `/not found/i` and a link to `#/`.
- [ ] **Step 6: Add workflows.** `ci.yml`: on push and pull request, Node 22, `npm ci`, `npm run lint`, `npm test`, `npm run build`. `deploy.yml`: on push to `main`, build with `VITE_GOOGLE_MAPS_API_KEY: ${{ secrets.VITE_GOOGLE_MAPS_API_KEY }}`, then `actions/configure-pages`, `actions/upload-pages-artifact` (path `dist`), `actions/deploy-pages`; permissions `pages: write`, `id-token: write`.
- [ ] **Step 7: Run** `npm run lint && npm test && npm run build`. Expected: all pass.
- [ ] **Step 8: Commit** `scaffold app shell, contracts and workflows`.

### Task 2: Core rules

**Files:**
- Create: `src/lib/geo.ts`, `src/lib/scoring.ts`, `src/lib/rng.ts`, `src/lib/format.ts`, `src/lib/scoring.fixtures.json`
- Test: `src/lib/geo.test.ts`, `scoring.test.ts`, `rng.test.ts`, `format.test.ts`

**Interfaces:**
- Consumes: `LatLng`, `Bounds` from `src/lib/types.ts`.
- Produces:

```ts
// geo.ts
export const EARTH_RADIUS_M = 6371008.8;
export function haversineM(a: LatLng, b: LatLng): number;
export function boundsDiagonalM(b: Bounds): number;          // south-west to north-east
export function boundsContains(b: Bounds, p: LatLng): boolean; // edges inclusive
export function boundsCenter(b: Bounds): LatLng;
// scoring.ts
export const MAX_ROUND_SCORE = 5000;
export const PERFECT_RADIUS_M = 15;
export function scoreForDistance(distanceM: number | null, scaleM: number): number;
// rng.ts
export function createRng(seed: number | string): () => number; // deterministic, [0, 1)
export function pickN<T>(items: readonly T[], n: number, rng: () => number): T[]; // n distinct, input untouched
// format.ts
export function formatDistance(m: number): string;
export function formatScore(n: number): string;
```

- [ ] **Step 1: Write the fixture file** `scoring.fixtures.json` (Phase 2's SQL test reuses it):

```json
[
  { "scaleM": 92045.016, "cases": [[0,5000],[15,5000],[16,4999],[100,4954],[1000,4493],[5000,2909],[10000,1690],[20000,570],[50000,22],[200000,0]] },
  { "scaleM": 4878.073,  "cases": [[0,5000],[15,5000],[100,4200],[500,1850],[1000,664],[3000,11]] },
  { "scaleM": 80000,     "cases": [[1015,4412],[8015,1839],[80015,0]] }
]
```

- [ ] **Step 2: Write the failing tests.**

```ts
// geo
const sky = { lat: -36.848448, lng: 174.762191 };
expect(haversineM(sky, sky)).toBe(0);
expect(haversineM(sky, { lat: -36.877, lng: 174.764 })).toBeCloseTo(3178.918, 2);
expect(haversineM(sky, { lat: -36.831, lng: 174.796 })).toBeCloseTo(3580.001, 2);
expect(boundsDiagonalM({ south: -37.12, west: 174.45, north: -36.55, east: 175.20 })).toBeCloseTo(92045.016, 2);
expect(boundsDiagonalM({ south: -36.865, west: 174.745, north: -36.835, east: 174.785 })).toBeCloseTo(4878.073, 2);
expect(boundsContains(b, { lat: b.south, lng: b.west })).toBe(true);
expect(boundsContains(b, { lat: b.north + 0.0001, lng: b.west })).toBe(false);
// scoring: every [distance, score] pair in the fixture file, plus
expect(scoreForDistance(null, 80000)).toBe(0);
expect(scoreForDistance(NaN, 80000)).toBe(0);
expect(scoreForDistance(-5, 80000)).toBe(5000);
expect(() => scoreForDistance(100, 0)).toThrow(RangeError);
// rng
expect(seq(createRng('a'), 5)).toEqual(seq(createRng('a'), 5));
expect(seq(createRng('a'), 5)).not.toEqual(seq(createRng('b'), 5));
expect(new Set(pickN([1,2,3,4,5,6], 4, createRng(1))).size).toBe(4);
expect(() => pickN([1,2], 3, createRng(1))).toThrow(RangeError);
// format
expect(formatDistance(840.4)).toBe('840 m');
expect(formatDistance(3178.9)).toBe('3.2 km');
expect(formatDistance(120400)).toBe('120 km');
expect(formatScore(4493)).toBe('4,493');
```

- [ ] **Step 3: Run** `npm test -- src/lib`. Expected: FAIL, modules not found.
- [ ] **Step 4: Implement** the four modules. `createRng` hashes a string seed to a 32-bit integer and runs mulberry32.
- [ ] **Step 5: Run** `npm test -- src/lib`. Expected: PASS.
- [ ] **Step 6: Commit** `add distance, scoring, seeded random and formatting`.

### Task 3: Official maps and seed set

**Files:**
- Create: `src/data/maps.ts`, `src/data/seedLocations.ts`
- Test: `src/data/maps.test.ts`, `src/data/seedLocations.test.ts`

**Interfaces:**
- Consumes: `boundsDiagonalM`, `boundsContains`, `haversineM`; `MapInfo`, `LatLng`.
- Produces:

```ts
// seedLocations.ts
export type SeedLocation = { id: string; name: string; lat: number; lng: number };
export const SEED_LOCATIONS: readonly SeedLocation[];
// maps.ts
export const OFFICIAL_MAPS: readonly MapInfo[];              // eight maps, spec table order
export function getMap(slug: string): MapInfo | undefined;
export function seedsForMap(slug: string): SeedLocation[];   // seeds inside the map's bounds
```

- [ ] **Step 1: Write the failing tests.**
  - `OFFICIAL_MAPS` slugs equal `['auckland','city-centre','central','north-shore','west','south','east','waiheke']`; each map's bounds equal the spec table; `scaleM` equals `boundsDiagonalM(bounds)`; `locationCount` equals `seedsForMap(slug).length`.
  - Seed ids are unique and match `/^seed-\d{3}$/`; `SEED_LOCATIONS.length >= 120`.
  - Every seed is inside the `auckland` bounds.
  - Minimum seeds per map: `city-centre` 12, `central` 25, `north-shore` 15, `west` 15, `south` 15, `east` 10, `waiheke` 8.
  - No two seeds are within 150 m of each other.
- [ ] **Step 2: Run** `npm test -- src/data`. Expected: FAIL.
- [ ] **Step 3: Implement.** Seeds are points on public, sealed roads that a Street View car would have driven: named intersections and main streets across every region, spread out rather than clustered on landmarks. `name` is a short human label for debugging only and is never shown during a round. Each map gets a one-sentence description in our own words.
- [ ] **Step 4: Run** `npm test -- src/data`. Expected: PASS.
- [ ] **Step 5: Commit** `add official maps and seed locations`.

### Task 4: In-browser backend

**Files:**
- Create: `src/api/localApi.ts`
- Modify: `src/api/index.ts` (replace the Task 1 placeholder)
- Test: `src/api/localApi.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3; `GameApi`, `GameError` from `types.ts`.
- Produces:

```ts
export type LocalApiDeps = {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  now: () => number;      // epoch ms
  random: () => number;   // [0, 1)
};
export function createLocalApi(deps: LocalApiDeps): GameApi;
export const STORAGE_KEY = 'pinpoint.games.v1';
// index.ts
export const api: GameApi; // createLocalApi over window.localStorage, Date.now, Math.random
```

Rules the tests below pin: settings are valid when `movement` is one of the three values, `rounds` is an integer 1 to 10, and `timeLimitS` is `null` or an integer 10 to 600. The round's `startedAt` is stamped on the first `getRound` and never restamped. A guess is late when `now > deadline + 2000`; a late guess is recorded as no guess. The answer is `resolvedActual` when given, else the seed's coordinates. The store keeps the 20 most recent games.

- [ ] **Step 1: Write the failing tests** with a fake storage (a `Map`), a settable clock and a seeded `random`.
  - `startGame('city-centre', DEFAULT_SETTINGS)` then `getRound` gives `roundNo: 1`, `totalRounds: 5`, a `target` with `lat`/`lng` inside the `city-centre` bounds, `deadline: null`, `totalScore: 0`.
  - Playing five rounds yields five distinct targets.
  - Guessing exactly the target gives `score: 5000`, `distanceM: 0`; `totalScore` accumulates; the fifth result has `finished: true`; `getSummary(...).totalScore` equals the sum and `rounds.length` is 5.
  - A guess 1,000 m from the target on `auckland` scores 4,493 (±1 for rounding of the offset).
  - `submitGuess(id, 1, null)` gives `score: 0`, `distanceM: null`, `guess: null`.
  - With `timeLimitS: 30`: a guess at +31.9 s is scored normally; a guess at +32.1 s is recorded as no guess.
  - Calling `getRound` again at +10 s returns the same `startedAt` and `deadline`.
  - `resolvedActual` replaces the seed coordinates as the answer in the result and in the summary.
  - A second `createLocalApi` on the same storage resumes: after two guesses, `getRound` returns `roundNo: 3`.
  - `reportBadLocation(id, 1)` returns round 1 with a different target that appears nowhere else in the game, with a fresh `startedAt`.
  - Errors, each a `GameError` with the named code: `startGame('nowhere', …)` → `unknown_map`; `rounds: 0`, `rounds: 11`, `timeLimitS: 5`, `movement: 'fly'` → `invalid_settings`; `submitGuess(id, 2, …)` during round 1 → `wrong_round`; submitting round 1 twice → `wrong_round`; `getRound` after the last round → `game_finished`; `getSummary` mid-game → `game_not_finished`; `getGame('missing')` → `unknown_game`.
  - Storage holding the string `'{not json'` behaves as empty.
  - Storage whose `setItem` throws: a full game still plays to the summary on the same instance.
  - After 25 games started, only the 20 most recent are retrievable.
- [ ] **Step 2: Run** `npm test -- src/api`. Expected: FAIL.
- [ ] **Step 3: Implement** `createLocalApi` and `index.ts`.
- [ ] **Step 4: Run** `npm test -- src/api`. Expected: PASS.
- [ ] **Step 5: Commit** `add in-browser game backend`.

### Task 5: Panorama providers

**Files:**
- Create: `src/pano/index.tsx`, `src/pano/MockPano.tsx`, `src/pano/GooglePano.tsx`, `src/pano/googleLoader.ts`, `src/pano/panoOptions.ts`
- Test: `src/pano/panoOptions.test.ts`, `src/pano/MockPano.test.tsx`, `src/pano/GooglePano.test.tsx`

**Interfaces:**
- Consumes: `PanoViewProps`, `Movement`, `config`.
- Produces:

```ts
export function PanoView(props: PanoViewProps): JSX.Element;           // index.tsx, picks by config.mapsProvider
export function loadGoogleMaps(apiKey: string): Promise<void>;         // googleLoader.ts, loads once; libraries maps, streetView, marker
export function panoOptionsFor(movement: Movement): google.maps.StreetViewPanoramaOptions;
export const SEED_RESOLVE_RADIUS_M = 250;
```

- Mock contract: root has `data-testid="mock-pano"` and `data-target` holding the JSON of `target`. After mount it calls `onReady(target)` for a position target and `onReady(null)` for a panorama-ID target. A panorama ID starting with `bad` calls `onError(new PanoError('not_found'))` instead, and one starting with `down` calls `onError(new PanoError('provider_down'))`. Changing `target` repeats this.
- Google contract: a position target is resolved with `StreetViewService.getPanorama({ location, radius: SEED_RESOLVE_RADIUS_M, sources: [OUTDOOR], preference: NEAREST })` and `onReady` receives the resolved position; a panorama-ID target uses `setPano` and `onReady(null)`. A lookup that finds nothing (`ZERO_RESULTS`) calls `onError(new PanoError('not_found'))`; any other failure, and Google's `gm_authFailure` callback, calls `onError(new PanoError('provider_down'))`. The component creates one `StreetViewPanorama` for its lifetime and reuses it when `target` changes, to keep billable loads low. A change of `resetSignal` returns the view to the starting panorama and heading. `onHeadingChange` fires on `pov_changed`. In `nmpz` a transparent element with `data-testid="pano-lock"` covers the panorama and swallows pointer and key input.

- [ ] **Step 1: Write the failing tests.**

```ts
// every movement: disableDefaultUI true, showRoadLabels false, addressControl false,
//   fullscreenControl false, motionTracking false, motionTrackingControl false
expect(panoOptionsFor('move')).toMatchObject({ linksControl: true, clickToGo: true, scrollwheel: true });
expect(panoOptionsFor('nomove')).toMatchObject({ linksControl: false, clickToGo: false, scrollwheel: true });
expect(panoOptionsFor('nmpz')).toMatchObject({ linksControl: false, clickToGo: false, scrollwheel: false });
```

  - `MockPano`: `onReady` called once with the position target; with `null` for `{ panoId: 'abc' }`; `onError` with `kind: 'not_found'` for `{ panoId: 'bad-1' }` and `kind: 'provider_down'` for `{ panoId: 'down-1' }`; a new target calls `onReady` again.
  - `GooglePano` with a stubbed `google.maps` global: a position target calls `getPanorama` with `radius: 250` and the outdoor source, then `onReady` with the stub's resolved position; a panorama-ID target calls `setPano('abc')` and `onReady(null)`; a service rejecting with `ZERO_RESULTS` calls `onError` with `kind: 'not_found'` and with `UNKNOWN_ERROR` with `kind: 'provider_down'`; two successive targets construct `StreetViewPanorama` once; `movement: 'nmpz'` renders `pano-lock` and `'move'` does not.
- [ ] **Step 2: Run** `npm test -- src/pano`. Expected: FAIL.
- [ ] **Step 3: Implement.** `GooglePano` is loaded lazily by the selector so the mock build never pulls the Google loader.
- [ ] **Step 4: Run** `npm test -- src/pano`. Expected: PASS.
- [ ] **Step 5: Commit** `add panorama providers`.

### Task 6: Map providers

**Files:**
- Create: `src/map/index.tsx`, `src/map/MockMap.tsx`, `src/map/GoogleMap.tsx`, `src/map/project.ts`
- Test: `src/map/project.test.ts`, `src/map/MockMap.test.tsx`

**Interfaces:**
- Consumes: `GuessMapProps`, `ResultMapProps`, `Bounds`, `LatLng`, `config`; `loadGoogleMaps` from `src/pano/googleLoader` (Task 5, already present on this track).
- Produces:

```ts
export function GuessMap(props: GuessMapProps): JSX.Element;    // index.tsx
export function ResultMap(props: ResultMapProps): JSX.Element;  // index.tsx
export function fractionToLatLng(b: Bounds, x: number, y: number): LatLng; // x, y in 0..1 from top-left, linear
export function latLngToFraction(b: Bounds, p: LatLng): { x: number; y: number };
```

- Mock contract: guess map root `data-testid="mock-map"`; a click calls `onGuessChange(fractionToLatLng(...))`; the pin is `data-testid="guess-pin"`; `disabled` ignores clicks. Result map root `data-testid="mock-result-map"` with one `data-testid="result-round"` per round.
- Google contract: the guess map fits the bounds, restricts panning to the bounds padded by 25%, sets `disableDefaultUI`, `zoomControl`, `clickableIcons: false`, `gestureHandling: 'greedy'` and a crosshair cursor; a click moves one marker and calls `onGuessChange`. The result map draws the answer marker, the guess marker and a line between them for each round, and fits all points.

- [ ] **Step 1: Write the failing tests.**

```ts
const b = { south: -37, west: 174, north: -36, east: 175 };
expect(fractionToLatLng(b, 0, 0)).toEqual({ lat: -36, lng: 174 });
expect(fractionToLatLng(b, 1, 1)).toEqual({ lat: -37, lng: 175 });
expect(fractionToLatLng(b, 0.5, 0.5)).toEqual({ lat: -36.5, lng: 174.5 });
// round trip within 1e-9 for (0.2, 0.7)
```

  - `MockGuessMap` with a stubbed 200 × 100 bounding rect: a click at (100, 50) calls `onGuessChange({ lat: -36.5, lng: 174.5 })`; with `disabled` it is not called; a `guess` prop renders `guess-pin`.
  - `MockResultMap` with three rounds renders three `result-round` elements.
- [ ] **Step 2: Run** `npm test -- src/map`. Expected: FAIL.
- [ ] **Step 3: Implement.** Google implementations are loaded lazily by the selector.
- [ ] **Step 4: Run** `npm test -- src/map`. Expected: PASS.
- [ ] **Step 5: Commit** `add map providers`.

### Task 7: Visual identity, home and play picker

**Files:**
- Create: `src/ui/theme.css`, shared components in `src/ui/`, `src/features/home/HomePage.tsx`, `src/features/play/PlayPage.tsx`
- Modify: `src/app/App.tsx` (layout chrome only)
- Test: `src/features/home/HomePage.test.tsx`, `src/features/play/PlayPage.test.tsx`

**Interfaces:**
- Consumes: `useApi()`, `GameSettings`, `DEFAULT_SETTINGS`, `MapInfo`.
- Produces: `HomePage`, `PlayPage` (default exports replacing the placeholders); design tokens as CSS custom properties in `theme.css`; shared `Button`, `Card`, `SegmentedControl` in `src/ui/`.
- Test IDs: `play-now` (home), `map-card-<slug>`, `movement-<move|nomove|nmpz>`, `timer-select`, `start-game`.

Use the frontend-design skill. Direction from the spec: a harbour-at-dusk palette (deep navy and teal, a pōhutukawa-red accent, warm sand neutrals), an identity of its own. Timer choices: Off, 30 s, 60 s, 2 min, 5 min. Only features that work are shown; no "coming soon" tiles.

- [ ] **Step 1: Write the failing tests** with a fake `GameApi` in `ApiProvider` and a memory router.
  - Home: clicking `play-now` calls `startGame('auckland', DEFAULT_SETTINGS)` and navigates to `/game/<returned id>`.
  - Play: all eight `map-card-<slug>` render with name, description and location count.
  - Play: choosing `map-card-west`, `movement-nomove`, timer `60`, then `start-game` calls `startGame('west', { movement: 'nomove', timeLimitS: 60, rounds: 5 })` and navigates to `/game/<id>`.
  - Play: if `startGame` rejects, an error message with `role="alert"` appears and the button is usable again.
  - Every control is reachable with Tab and activates with Enter or Space.
- [ ] **Step 2: Run** `npm test -- src/features`. Expected: FAIL.
- [ ] **Step 3: Implement** tokens, shared components and both pages.
- [ ] **Step 4: Run** `npm test -- src/features`. Expected: PASS.
- [ ] **Step 5: Commit** `add visual identity, home and play picker`.

### Task 8: Game screen

**Files:**
- Create: `src/game/soloMachine.ts`, `src/game/useSoloGame.ts`, `src/game/GameScreen.tsx`, `src/game/Hud.tsx`, `src/game/GuessPanel.tsx`, `src/game/RoundResult.tsx`, `src/game/Summary.tsx`
- Test: `src/game/soloMachine.test.ts`, `src/game/GameScreen.test.tsx`

**Interfaces:**
- Consumes: `useApi()`, `PanoView` (as amended by Task 11: `onReady()` takes no argument, `northSignal`, mock signal attributes), `GuessMap`, `ResultMap`, `formatDistance`, `formatScore`, the `src/ui` components and tokens.
- Produces:

```ts
export type SoloState =
  | { phase: 'loading' }
  | { phase: 'guessing'; game: GameHandle; round: RoundInfo; guess: LatLng | null;
      panoReady: boolean; submitting: boolean }
  | { phase: 'result'; game: GameHandle; result: GuessResult }
  | { phase: 'summary'; summary: GameSummary }
  | { phase: 'error'; code: GameErrorCode | 'unexpected'; message: string };
export type SoloEvent =
  | { type: 'ROUND_LOADED'; game: GameHandle; round: RoundInfo }
  | { type: 'PANO_READY' }
  | { type: 'GUESS_MOVED'; guess: LatLng }
  | { type: 'SUBMIT_STARTED' }
  | { type: 'RESULT'; result: GuessResult }
  | { type: 'SUMMARY_LOADED'; summary: GameSummary }
  | { type: 'FAILED'; code: GameErrorCode | 'unexpected'; message: string };
export function soloReducer(state: SoloState, event: SoloEvent): SoloState;
export function useSoloGame(gameId: string): { state: SoloState; moveGuess(g: LatLng): void;
  submit(): void; next(): void; panoReady(): void; panoFailed(error: Error): void };
```

- Test IDs: `hud-round`, `hud-score`, `hud-timer`, `compass`, `guess-button`, `return-to-start`, `round-result`, `result-distance`, `result-score`, `next-button`, `summary`, `summary-total`, `play-again`, `change-map`, `game-error`.

Behaviour: the panorama fills the screen. The guess map sits bottom-right, small, and grows on hover, focus or tap; on narrow screens a button opens it as a sheet. `guess-button` is disabled until a pin is placed. `return-to-start` shows only when movement is `move`. When the deadline passes the screen submits the placed pin, or no guess if there is none, and the result reads "Time's up". A `not_found` panorama failure calls `reportBadLocation` and loads the replacement, up to three times, then shows `game-error`. A `provider_down` failure never calls `reportBadLocation`: it shows `game-error` reading "Street View is at its limit right now. Try again tomorrow." The screen mounts exactly one `PanoView`, one `GuessMap` and one `ResultMap` for its whole life and hides them rather than unmounting them, because Google bills each new panorama or map object; the summary reuses the same `ResultMap`. No position from the panorama provider is ever stored or sent anywhere. Space or Enter presses the primary button of the current phase. R returns to the start when movement is `move`. N faces north unless movement is `nmpz`. The `compass` shows the current heading and faces north when pressed. `play-again` starts a new game on the same map and settings; `change-map` goes to `/play`. Opening a finished game shows its summary.

- [ ] **Step 1: Write the failing reducer tests.**
  - `loading` + `ROUND_LOADED` → `guessing` with `guess: null`, `panoReady: false`, `submitting: false`; `PANO_READY` sets `panoReady`.
  - `GUESS_MOVED` updates `guess`; it is ignored while `submitting` is true.
  - `SUBMIT_STARTED` sets `submitting`; a second `SUBMIT_STARTED` returns the same state object.
  - `RESULT` → `result`; `ROUND_LOADED` from `result` → `guessing`; `SUMMARY_LOADED` → `summary`.
  - `FAILED` from any phase → `error` with the code.
  - Events that do not apply to the current phase return the same state object.
- [ ] **Step 2: Write the failing screen tests** using `createLocalApi` with fake storage and clock, mock providers, and a memory router.
  - Play one round: click `mock-map`, click `guess-button`, see `round-result` with `result-score` and `result-distance`.
  - Play all five: `summary-total` shows the sum out of `25,000`.
  - `guess-button` is disabled before a pin is placed.
  - Double-clicking `guess-button` calls `submitGuess` once.
  - With `timeLimitS: 10` and fake timers, advancing 10 s with no pin shows "Time's up" and a score of 0.
  - Mounting on a round whose deadline passed 60 s ago shows the timed-out result without waiting.
  - A target the mock rejects (`bad-…`, served by a thin wrapper around the local api that swaps the first round's target) triggers `reportBadLocation` once and the round continues on the replacement.
  - A `down-…` target shows `game-error` with the limit message and `reportBadLocation` is not called.
  - `/game/missing` shows `game-error` with a link home.
  - Mounting on a finished game shows `summary`.
  - `return-to-start` is present for `move` and absent for `nomove`.
  - Through five rounds and the summary, `mock-pano`, `mock-map` and `mock-result-map` are each the same DOM element throughout (never remounted).
  - Pressing R raises the mock panorama's `data-reset-signal`; pressing N or the `compass` raises its `data-north-signal`; with `nmpz` neither key does anything.
- [ ] **Step 3: Run** `npm test -- src/game`. Expected: FAIL.
- [ ] **Step 4: Implement** the reducer, hook and components.
- [ ] **Step 5: Run** `npm test -- src/game`. Expected: PASS.
- [ ] **Step 6: Commit** `add solo game screen`.

### Task 9: End-to-end tests, guide and release

**Files:**
- Create: `playwright.config.ts`, `e2e/solo.spec.ts`, `README.md`
- Modify: `.github/workflows/ci.yml` (add the end-to-end job)

**Interfaces:**
- Consumes: the test IDs from Tasks 5 to 8.

- [ ] **Step 1: Configure Playwright** to build and serve with `VITE_MAPS_PROVIDER=mock` (`npm run build && npm run preview`), projects `desktop` (1280 × 800) and `phone` (390 × 844, touch), `trace: 'off'`. Add `@playwright/test` as a dev dependency; when the environment variable `PW_CHROMIUM_PATH` is set, launch with that `executablePath` (the build container has Chromium at `/opt/pw-browsers/chromium` and must not download another); CI runs `npx playwright install --with-deps chromium`.
- [ ] **Step 2: Write `e2e/solo.spec.ts`.**
  - Home → `play-now` → five rounds of click map, `guess-button`, `next-button` → `summary-total` visible and matching `/\d{1,2},\d{3} ?\/ ?25,000/`.
  - Play picker: `map-card-city-centre`, `movement-nomove`, timer 30 → game starts, `hud-timer` visible, `return-to-start` absent.
  - Reload during round 3: `hud-round` still reads round 3.
  - Phone project: after tapping the map, `guess-button` is inside the viewport.
  - `/about` shows the Google terms link and both data credit lines.
  - Phone project, play picker: `start-game` is inside the viewport before any scrolling.
  - `leave-game`, then confirming, returns to the home page.
  - After clicking the map to place a pin, pressing Space submits the guess.
  - Each test saves a screenshot to `e2e/screenshots/`.
- [ ] **Step 3: Run** `npm run test:e2e -- --trace off`. Expected: PASS on both projects.
- [ ] **Step 4: Write `README.md`:** what the game is, local run, the mock and Google provider switch, Google key setup (enable Maps JavaScript API, restrict the key to the Pages address and `localhost` and to that one API, add the `VITE_GOOGLE_MAPS_API_KEY` repo secret; a free-trial billing account cannot be charged and cannot change quotas, so set the per-day cap on the Maps JavaScript API quota when upgrading to a paid account), how deploy works, how the seed and suburb data are rebuilt (`scripts/data`), and the data credits. Also widen `.gitignore` to every `.env*` file except `.env.example`, and declare `engines.node` `>=22` in `package.json`.
- [ ] **Step 5: Run** `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`. Expected: all pass.
- [ ] **Step 6: Commit** `add end-to-end tests and setup guide`, merge to `main`, confirm the Pages deploy succeeds and the live address loads.

### Task 10: Road-sampled seed set and suburb data

**Files:**
- Create: `scripts/data/requirements.txt`, `scripts/data/fetch_overture.py`, `scripts/data/build_suburbs.py`, `scripts/data/build_seeds.py`, `scripts/data/README.md`, `data/geo/suburbs.geojson`, `data/geo/README.md`, `src/data/suburbsFile.test.ts`
- Modify: `src/data/seedLocations.ts` (now generated), `src/data/seedLocations.test.ts`

**Interfaces:**
- Consumes: the `SeedLocation` type and the official map bounds from Task 3.
- Produces: `SEED_LOCATIONS` (same type, about 450 entries) and `data/geo/suburbs.geojson`, a FeatureCollection whose features carry `{ id: string, name: string, kind: 'suburb' | 'locality' | 'island', aliases: string[] }`, used from Phase 2 on.

Rules the scripts implement:

- **Roads.** Overture Maps transportation segments (`theme=transportation/type=segment`, latest release) intersecting the All Auckland bounds, read with pyarrow over anonymous S3 with bounding-box pruning. Keep `subtype` `road` with a primary name and `class` one of `residential`, `living_street`, `unclassified`, `tertiary`, `secondary`, `primary`. Drop tunnels, link roads, unpaved surfaces and anything with an access restriction.
- **Suburbs.** LINZ NZ Suburbs and Localities from the pinned `jxeeno/anz-admin-pmtiles` release `boundaries-au202611-nz20261201` (`boundaries-pip.fgb`), clipped to the All Auckland bounds, simplified with 5 m Douglas-Peucker and no cleaning step that moves boundaries, six decimals. `aliases` is the layer's `additional_name` split on commas.
- **Sampling.** Fixed random seed. A candidate is a point between 20% and 80% of the way along a segment at least 60 m long, drawn with probability proportional to segment length. Reject it if it is within 250 m of an accepted seed (150 m inside City Centre) or more than 150 m from every suburb polygon.
- **Quotas,** filled in this order so small maps are not starved, each counting seeds already inside the map: `city-centre` 40, `waiheke` 25, `east` 50, `north-shore` 70, `west` 70, `south` 80, `central` 90, then 40 more inside `auckland` but outside the seven regional maps.
- **Output.** `name` is `<road name>, <suburb name>` (nearest polygon within 150 m), ids `seed-001` upward, coordinates to six decimals, and a header comment saying the file is generated and by which script.

- [ ] **Step 1: Update the tests.** In `seedLocations.test.ts`: `SEED_LOCATIONS.length >= 400`; minimums `city-centre` 30, `central` 80, `north-shore` 60, `west` 60, `south` 70, `east` 40, `waiheke` 20; every seed inside the `auckland` bounds; ids unique and matching `/^seed-\d{3}$/`; no two seeds within 150 m; every `name` has the form `road, suburb`. In `suburbsFile.test.ts`: the file parses, has at least 280 features, ids are unique, every feature has a non-empty `name`, a `kind` from the three values and an `aliases` array, and the names include `Ponsonby`, `Takapuna`, `Henderson`, `Howick`, `Ōtāhuhu` and `Oneroa`.
- [ ] **Step 2: Run** `npm test -- src/data`. Expected: FAIL on the seed count and the missing suburbs file.
- [ ] **Step 3: Write and run the scripts,** then commit their outputs. `scripts/data/README.md` gives the exact commands; `data/geo/README.md` names each source, its licence, the pinned release and the credit lines from the spec.
- [ ] **Step 4: Run** `npm test -- src/data`. Expected: PASS.
- [ ] **Step 5: Commit** `generate seed locations from road data and add suburb polygons`.

### Task 11: Provider rules and answer contract

**Files:**
- Create: `src/pano/lookup.ts`, `src/pano/lookup.test.ts`
- Modify: `src/lib/types.ts`, `src/api/localApi.ts`, `src/api/localApi.test.ts`, `src/pano/GooglePano.tsx`, `src/pano/MockPano.tsx`, `src/pano/panoOptions.ts` and the tests beside them

**Interfaces:**
- Consumes: the panorama seam from Task 5 and the in-browser backend from Task 4.
- Produces:

```ts
// src/lib/types.ts, matching the spec's "Client architecture" section as amended
interface PanoViewProps { target: PanoTarget; heading?: number; movement: Movement;
  onReady?: () => void; onError?: (error: Error) => void;
  resetSignal?: number; northSignal?: number; onHeadingChange?: (heading: number) => void }
// GameApi.submitGuess loses its fourth parameter:
submitGuess(gameId: string, roundNo: number, guess: LatLng | null): Promise<GuessResult>;

// src/pano/lookup.ts
export const SEED_RESOLVE_RADIUS_M = 50;   // moves here from its Task 5 home
export const LOOKUP_RETRIES = 2;
export function isOfficialPanorama(data: google.maps.StreetViewPanoramaData): boolean;
export function lookupPanorama(service: google.maps.StreetViewService, target: PanoTarget,
  opts?: { retryDelayMs?: number }): Promise<string>;   // a panorama ID, or rejects with PanoError
```

- Mock contract additions: the `mock-pano` root carries `data-reset-signal` and `data-north-signal` holding the current prop values (`0` when absent), and `onReady()` is called with no argument.

Rules (from the spec's "Platform rules"):

- A position target is looked up with `{ location, radius: SEED_RESOLVE_RADIUS_M, sources: [GOOGLE, OUTDOOR], preference: NEAREST }`; a panorama-ID target with `{ pano }`. Either result is accepted only when `isOfficialPanorama` holds: the copyright text contains `Google` and there is at least one link.
- `ZERO_RESULTS` or a rejected result is `PanoError('not_found')`, with no retry. `UNKNOWN_ERROR` is retried `LOOKUP_RETRIES` times, waiting `retryDelayMs` (default 400) then double, before `PanoError('provider_down')`.
- The viewer is only ever given a panorama ID (`setPano`), never a position.
- After `gm_authFailure` fires, every later lookup short-circuits to `PanoError('provider_down')` without calling Google.
- A change of `northSignal` sets the heading to 0 and keeps the pitch.
- No position leaves the panorama component: `onReady` has no argument and nothing is logged.
- The in-browser backend scores against the seed's own coordinate. Remove the `resolvedActual` parameter and everything that stored it.

- [ ] **Step 1: Write the failing tests.**
  - `lookup.test.ts` with a stub service: a position target sends the radius 50, both sources and the nearest preference, and resolves the stub's panorama ID; a panorama-ID target sends `{ pano: 'abc' }`; third-party copyright rejects `not_found`; zero links rejects `not_found`; `ZERO_RESULTS` rejects `not_found` after one call; `UNKNOWN_ERROR` twice then success resolves after three calls (fake timers); `UNKNOWN_ERROR` three times rejects `provider_down` after three calls.
  - `GooglePano.test.tsx`: the panorama is shown with `setPano(<looked-up id>)` and `setPosition` is never called; `onReady` receives no arguments; a `northSignal` change calls `setPov` with heading 0 and the existing pitch; after the stubbed `gm_authFailure` fires, a new target calls `onError` with `provider_down` and the service is not called again.
  - `MockPano.test.tsx`: the two signal attributes follow the props; `onReady` receives no arguments.
  - `localApi.test.ts`: drop the `resolvedActual` cases; the result's `actual` equals the seed's coordinate.
- [ ] **Step 2: Run** `npm test -- src/pano src/api`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -- src/pano src/api`. Expected: PASS.
- [ ] **Step 5: Commit** `apply provider rules and score against own coordinates`.

### Task 12: About and credits page

**Files:**
- Create: `src/features/about/AboutPage.tsx`, `src/features/about/AboutPage.test.tsx`
- Modify: `src/app/routes.tsx` (add `/about`), the layout chrome from Task 7 (an "About and credits" link wherever the chrome shows), `src/app/App.test.tsx` if the chrome change affects it

**Interfaces:**
- Consumes: the `src/ui` components and tokens from Task 7.
- Produces: route `/about`; test IDs `about-page` and `about-link`.

Content, in our own words: what the game is; that it uses Google Maps Platform and that use of its maps and Street View is subject to the Google Maps/Google Earth Additional Terms of Service (`https://maps.google.com/help/terms_maps.html`) and the Google Privacy Policy (`https://policies.google.com/privacy`); the two data credit lines exactly as written in the spec's Locations section; that the site is for a general audience and is not directed at children; that solo games are stored only in this browser; a link to the source at `https://github.com/TechnologicTEC/pinpoint-akl`.

- [ ] **Step 1: Write the failing tests.** `#/about` renders `about-page`; the two Google links have exactly those `href` values and open in a new tab with `rel="noopener noreferrer"`; both credit lines appear verbatim; `about-link` is present on `/` and `/play` and absent on `/game/x`.
- [ ] **Step 2: Run** `npm test -- src/features/about src/app`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -- src/features/about src/app`. Expected: PASS.
- [ ] **Step 5: Commit** `add about and credits page`.

### Task 13: Seed sampling corrections

**Files:**
- Modify: `scripts/data/build_seeds.py`, `scripts/data/fetch_overture.py`, `scripts/data/README.md`, `src/data/seedLocations.ts` (regenerated), `src/data/seedLocations.test.ts`

**Interfaces:**
- Consumes: the data pipeline from Task 10.
- Produces: a regenerated `SEED_LOCATIONS` of the same type.

These rules replace the matching rules of Task 10:

- **One-way roads stay.** Overture records a one-way street as an access restriction that denies one heading. Drop a segment only when a restriction denies general traffic in both directions (access type `denied` with no heading condition, and either no mode condition or one that includes motor vehicles), or limits the road to private, customer, destination, delivery, farm or forestry use. A restriction that applies to one heading only, or only to another mode such as buses or heavy vehicles, does not drop the segment.
- **Roads under construction are dropped.**
- **Quotas,** in the same filling order: `city-centre` 40, `waiheke` 30, `east` 60, `north-shore` 85, `west` 85, `south` 95, `central` 110, then 60 more inside `auckland` outside the seven regional maps.
- **Robust count.** The random seed stays a named constant. The generator must produce at least 430 seeds for every random seed from 0 to 19, so a rebuild does not depend on one lucky value.
- Columns that are fetched but never read are removed from the fetch.

- [ ] **Step 1: Update the tests** in `seedLocations.test.ts`: `SEED_LOCATIONS.length >= 430`; minimums `city-centre` 30, `central` 95, `north-shore` 70, `west` 70, `south` 80, `east` 45, `waiheke` 22; at least 60 seeds lie inside `central` and outside `city-centre`. Everything else stays.
- [ ] **Step 2: Run** `npm test -- src/data`. Expected: FAIL on the new counts.
- [ ] **Step 3: Change the scripts and regenerate.** Report how many segments and kilometres each drop rule removes before and after, the seed counts for random seeds 0 to 19, and the per-map counts of the committed file.
- [ ] **Step 4: Run** `npm test -- src/data`. Expected: PASS.
- [ ] **Step 5: Commit** `keep one-way roads and rebalance seed quotas`.

### Task 14: Game screen follow-ups

**Files:**
- Modify: `src/game/useGameKeys.ts`, `src/game/useSoloGame.ts`, `src/game/GameScreen.tsx`, `src/game/Hud.tsx`, `src/features/play/PlayPage.tsx`, and the tests beside them

**Interfaces:**
- Consumes: the game screen from Task 8 and the play picker from Task 7.
- Produces: test ID `leave-game` in the game HUD, with `leave-confirm` and `leave-cancel` for its confirmation step.

Rules:

- **Keys.** Space or Enter presses the main button unless the key event's target is an interactive control: `button`, `a[href]`, `input`, `select`, `textarea`, `summary`, or an element with `role="button"`, `role="link"` or `contenteditable`. A key pressed while focus is on a non-interactive element inside a map or the panorama, as it is right after clicking the map to place the pin, does press the main button. Shift counts as a modifier key along with Ctrl, Alt and Meta. This replaces Task 8's wider rule that ignored every key event inside the maps or the panorama.
- **Leaving.** The HUD has a `leave-game` control. Pressing it asks in place, without a browser dialog: `leave-confirm` goes to the home page and `leave-cancel` or Escape dismisses the question. Space and Enter never confirm it unless it has focus.
- **Provider failure at any time.** A `provider_down` failure that arrives while the result or the summary is showing, including a failure to load Google's script, is remembered; the next time the screen needs the panorama it shows `game-error` with the limit message and never calls `reportBadLocation`.
- **Stacking.** The panorama's wrapper creates its own stacking context so nothing Google draws can rise above the game's overlays.
- **Play picker on narrow screens.** The `start-game` button stays visible at the bottom of the viewport while the map cards scroll; on wide screens the layout is unchanged.

- [ ] **Step 1: Write the failing tests.**
  - Keys: Space with a plain `div` inside `mock-map` as the target submits the guess; Space with a `button` as the target does not; Shift+Space does not.
  - Leaving: `leave-game` shows `leave-confirm` and `leave-cancel`; `leave-confirm` navigates to `/`; `leave-cancel` and Escape each dismiss the question and the round continues; Space while the question is open and unfocused does not leave.
  - Provider failure: a `provider_down` error reported during the result phase leads to `game-error` with the limit message when the next round is requested, and `reportBadLocation` is not called.
- [ ] **Step 2: Run** `npm test -- src/game src/features/play`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -- src/game src/features/play`. Expected: PASS.
- [ ] **Step 5: Commit** `game screen follow-ups: keys, leaving, provider failures, sticky start`.
