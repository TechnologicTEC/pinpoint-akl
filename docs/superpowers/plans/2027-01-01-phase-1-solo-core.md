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

## Execution Order

Task 1 first. Then three tracks in parallel, each in its own worktree and touching only its own files: **Track A** Tasks 2 → 3 → 4, **Track B** Tasks 5 → 6, **Track C** Task 7. Task 8 after all three tracks merge. Task 9 last.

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
- Consumes: `useApi()`, `PanoView`, `GuessMap`, `ResultMap`, `formatDistance`, `formatScore`, the `src/ui` components and tokens.
- Produces:

```ts
export type SoloState =
  | { phase: 'loading' }
  | { phase: 'guessing'; game: GameHandle; round: RoundInfo; guess: LatLng | null;
      resolvedActual: LatLng | null; submitting: boolean }
  | { phase: 'result'; game: GameHandle; result: GuessResult }
  | { phase: 'summary'; summary: GameSummary }
  | { phase: 'error'; code: GameErrorCode | 'unexpected'; message: string };
export type SoloEvent =
  | { type: 'ROUND_LOADED'; game: GameHandle; round: RoundInfo }
  | { type: 'PANO_READY'; resolved: LatLng | null }
  | { type: 'GUESS_MOVED'; guess: LatLng }
  | { type: 'SUBMIT_STARTED' }
  | { type: 'RESULT'; result: GuessResult }
  | { type: 'SUMMARY_LOADED'; summary: GameSummary }
  | { type: 'FAILED'; code: GameErrorCode | 'unexpected'; message: string };
export function soloReducer(state: SoloState, event: SoloEvent): SoloState;
export function useSoloGame(gameId: string): { state: SoloState; moveGuess(g: LatLng): void;
  submit(): void; next(): void; panoReady(p: LatLng | null): void; panoFailed(): void };
```

- Test IDs: `hud-round`, `hud-score`, `hud-timer`, `guess-button`, `return-to-start`, `round-result`, `result-distance`, `result-score`, `next-button`, `summary`, `summary-total`, `play-again`, `change-map`, `game-error`.

Behaviour: the panorama fills the screen. The guess map sits bottom-right, small, and grows on hover, focus or tap; on narrow screens a button opens it as a sheet. `guess-button` is disabled until a pin is placed. `return-to-start` shows only when movement is `move`. When the deadline passes the screen submits the placed pin, or no guess if there is none, and the result reads "Time's up". A `not_found` panorama failure calls `reportBadLocation` and loads the replacement, up to three times, then shows `game-error`. A `provider_down` failure never calls `reportBadLocation`: it shows `game-error` reading "Street View is at its limit right now. Try again tomorrow." `PanoView` stays mounted from the first round to the summary (hidden behind the result view) so the provider's panorama object is reused. Space or Enter presses the primary button of the current phase. `play-again` starts a new game on the same map and settings; `change-map` goes to `/play`. Opening a finished game shows its summary.

- [ ] **Step 1: Write the failing reducer tests.**
  - `loading` + `ROUND_LOADED` → `guessing` with `guess: null`, `submitting: false`.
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
  - Each test saves a screenshot to `e2e/screenshots/`.
- [ ] **Step 3: Run** `npm run test:e2e -- --trace off`. Expected: PASS on both projects.
- [ ] **Step 4: Write `README.md`:** what the game is, local run, the mock and Google provider switch, Google key setup (enable Maps JavaScript API, restrict the key to the Pages address and `localhost`, set daily quota caps, add the `VITE_GOOGLE_MAPS_API_KEY` repo secret), and how deploy works.
- [ ] **Step 5: Run** `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`. Expected: all pass.
- [ ] **Step 6: Commit** `add end-to-end tests and setup guide`, merge to `main`, confirm the Pages deploy succeeds and the live address loads.
