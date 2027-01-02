# Pinpoint AKL: design

Date: 2027-01-01. Status: approved by the owner; amended the same day after the research in "Platform rules" below.

## Intent

A public website where people play a street-view location guessing game set only in Auckland, New Zealand. A player is dropped at a street-level panorama somewhere in Auckland, looks around, drops a pin on a map where they think they are, and scores by how close the pin is. It must support solo play, live multiplayer, and the surrounding features players expect from the genre (daily challenge, share links, streaks, leaderboards, ranked play, profiles, a map maker).

It is an **original game in the genre**. It uses the genre's mechanics but has its own name, visual identity, copy and mode names. Nothing in it may imitate another game's branding, art or UI layout. "Pinpoint AKL" is a working title.

## Goals

- Anyone can open the site and be playing within two clicks, with no sign-up.
- Solo, shared (daily, challenge links) and live multiplayer play all work on desktop and phone browsers.
- Scores, health, eliminations and ratings are decided on the server.
- Runs on free tiers: GitHub Pages, Supabase free plan, Google Maps Platform free monthly allowance.

## Non-goals

Paid subscriptions, native mobile apps, geography quizzes, tournament tooling, spectator mode, chat (only preset reactions), moderation beyond a nickname filter.

## Anti-goals

- Looking or reading like a copy of an existing game.
- Requiring an account before the first game.
- A client that can forge its own score by calling the database directly.
- Unbounded Google billing. The setup guide must tell the owner to set daily quota caps.

## Constraints

- **Static hosting.** GitHub Pages serves the site, so routing is hash-based (`/#/game/…`) and all server logic lives in Supabase.
- **Google terms.** Street View may not be shown beside a non-Google map, so the guess map and result map are Google Maps too.
- **Honest limit on anti-cheat.** The browser must be told which panorama to show, and a panorama's position can be looked up. Before a guess the server sends only the panorama ID, never coordinates. That stops casual peeking, not a determined cheat.
- **Build environment.** The build container cannot reach Google's map hosts, so automated tests use mock panorama and map providers. Real Street View is checked by the owner on the live site.
- **Secrets.** The Google key lives only in GitHub Actions secrets and the built site. It is never pasted into chat or committed.
- **Supabase dashboard settings the build cannot change:** anonymous sign-ins must be enabled and the Site URL set. The owner does both.
- **Address.** The site lives at `https://<owner>.github.io/<repo>/` with no custom domain. The app uses relative asset paths, so only share links depend on the repo name; renaming the repo later breaks old links.
- **Traffic assumption (builder's call).** Hobby scale, inside the free allowances. Google bills one event for each Street View panorama object and each map object that shows imagery, and nothing more for walking, panning or changing panorama. So a game screen creates one panorama object, one guess map and one result map, keeps them mounted and hides rather than recreates them; the summary reuses the result map. Panoramas are created only on screens reached by a person's click. A key or billing failure (Google's `gm_authFailure` callback, or a lookup failing twice with an unknown error) is told apart from a dead panorama: the player sees a notice that Street View is not available right now and what to do (check the connection and reload, or come back later), no location is flagged stale, and a ranked match in which any player reports it is voided with no rating change. Running out of daily quota cannot be detected reliably (Google shows a degraded image without calling back), so the notice may not appear in that case.

## Approaches considered

1. **GitHub Pages + Supabase, rules in Postgres functions (chosen by the owner).** Everything deploys from the build session with connected accounts, on free tiers. Rules run in one transaction per action. Cost: real-time is "notify, then fetch" rather than a tick-driven game server, which is fine for a turn-paced game.
2. **Dedicated WebSocket game server (Node) plus Postgres.** Most natural for live rooms, but needs a host account the build does not have, and free hosts sleep.
3. **Cloudflare Pages + Workers with one Durable Object per room.** A strong fit, but needs the owner's Cloudflare account and API token.

## Decided by the owner

- Imagery: Google Street View with the owner's key.
- Hosting: GitHub Pages + Supabase.
- Supabase: pause the existing `wardrobe` project, create a new dedicated project in Sydney (`ap-southeast-2`).
- No project report. A short README (setup, run, deploy) only.

Everything below is the builder's call unless marked otherwise.

## Stack

Vite, React, TypeScript (strict), Tailwind CSS v4, Zustand, React Router (hash router), `@googlemaps/js-api-loader`, `@supabase/supabase-js` v2. Tests: Vitest + Testing Library, Playwright, Node integration scripts. Node 22.

Environment variables (all `VITE_`, all public by nature):

| Name | Meaning | Default |
|---|---|---|
| `VITE_MAPS_PROVIDER` | `google` or `mock` | `mock` when no Google key is set |
| `VITE_GOOGLE_MAPS_API_KEY` | browser key, referrer-restricted | none |
| `VITE_BACKEND` | `local` or `supabase` | `local` until Phase 2 ships |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | project address and publishable key (Phase 1 scaffolded the second as `VITE_SUPABASE_ANON_KEY`; Phase 2 renames it) | none |

## Core rules

**Distance.** Haversine with Earth radius `6371008.8` m, implemented identically in TypeScript and SQL.

**Round score.** `score = round(5000 × e^(−10 × max(0, d − 15) ÷ scale))`, where `d` is the distance in metres and `scale` is the map's bounds diagonal in metres. Within 15 m is a perfect 5,000. No guess scores 0. A game's total is the sum of its rounds (five rounds, 25,000 maximum).

**Movement settings.** `move` (walk, pan, zoom), `nomove` (pan and zoom only), `nmpz` (fixed view).

**Round timer.** Off, or 10 to 600 seconds. The server stamps the round start when the client first fetches the round. A guess arriving more than 2 seconds after the deadline counts as no guess.

**Official maps.** Each has a slug, a name and a rectangular bounds; `scale` is the bounds diagonal.

| Slug | Name | South, West, North, East |
|---|---|---|
| `auckland` | All Auckland | −37.12, 174.45, −36.55, 175.20 |
| `city-centre` | City Centre | −36.865, 174.745, −36.835, 174.785 |
| `central` | Central Isthmus | −36.94, 174.68, −36.83, 174.87 |
| `north-shore` | North Shore | −36.83, 174.68, −36.68, 174.80 |
| `west` | West | −36.97, 174.50, −36.78, 174.70 |
| `south` | South | −37.12, 174.72, −36.92, 175.00 |
| `east` | East | −36.95, 174.85, −36.84, 175.00 |
| `waiheke` | Waiheke and Gulf | −36.85, 174.98, −36.75, 175.20 |
| `north` | Hibiscus Coast and North | −36.68, 174.45, −36.55, 174.86 |

A location belongs to every official map whose bounds contain it.

## Locations

- **The game's locations are its own coordinates.** Every location is a point sampled along a public road centreline from open road data (Overture Maps transportation segments, derived from OpenStreetMap, ODbL), tagged with its road name, suburb and the official maps that contain it.
- **Nothing Google returns is stored except panorama IDs.** Google's terms give no right to keep the coordinates the Street View service returns; its Street View policies do allow keeping panorama IDs. Positions returned by Google are used in memory only and never written to storage, the database or logs.
- **Scoring uses the game's own coordinate.** Panoramas sit on the road a few metres from the centreline, so the 15 m perfect radius absorbs the difference. No backend ever accepts an answer position from the client.
- **Seed set (Phase 1).** About 450 road-sampled points bundled with the client, built by a script in the repo from the road data and the suburb polygons. With no panorama ID, the Google provider looks up the nearest official panorama within 50 m of the seed and shows that panorama.
- **Candidate pool (Phase 2).** About 20,000 road-sampled candidates loaded into Supabase. An owner-only page in the site (`/admin/pool`) checks candidates in the owner's browser with the Maps JavaScript API's free Street View lookup (official Google outdoor panorama within 25 m, Google copyright, at least one link to a neighbouring panorama) and saves each candidate's panorama ID and a verified flag through an RPC that only a profile flagged `is_admin` may call. Server games draw only verified locations; an official map becomes available on the server once it has at least 150 verified. The panorama IDs are never committed to the public repo.
- **Stale panoramas.** If a panorama fails to load, the client reports it; the backend swaps in another location for that round and flags the bad one for re-checking.
- **Suburbs.** LINZ "NZ Suburbs and Localities" (CC BY 4.0), taken from the current monthly mirror published as GitHub release assets by `jxeeno/anz-admin-pmtiles` (release tag pinned), clipped to the All Auckland bounds and simplified at 5 m: 284 features (202 suburbs, 33 localities, 49 islands) with official macronised names. Stored in PostGIS for lookups and shipped to the client as a static GeoJSON of about 1.3 MB for drawing. The layer's `additional_name` field supplies everyday aliases (Newton is Auckland Central, Balmoral is Mount Eden). A point in no polygon (bridges, foreshore) takes the nearest polygon within 150 m; beyond that it has no suburb and is not used for suburb modes.
- **Credits shown in the site:** "Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)" and "Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL".

## Client architecture

Two seams keep the game testable without Google or Supabase.

**Provider seam** (`VITE_MAPS_PROVIDER`):

```ts
type LatLng = { lat: number; lng: number };
type Bounds = { south: number; west: number; north: number; east: number };
type Movement = 'move' | 'nomove' | 'nmpz';
type PanoTarget = { panoId: string } | LatLng;

interface PanoViewProps {
  target: PanoTarget;
  heading?: number;
  movement: Movement;
  onReady?: () => void;                          // the panorama is showing
  onError?: (error: Error) => void;              // a PanoError: 'not_found' or 'provider_down'
  resetSignal?: number;                          // a change returns the view to its start
  northSignal?: number;                          // a change turns the view to face north
  onHeadingChange?: (heading: number) => void;   // for the compass
}
interface GuessMapProps {
  bounds: Bounds;
  guess: LatLng | null;
  onGuessChange: (guess: LatLng) => void;
  disabled?: boolean;
}
interface ResultMapProps {
  bounds: Bounds;
  rounds: { actual: LatLng; guess: LatLng | null; label?: string; color?: string }[];
}
```

`PanoView`, `GuessMap` and `ResultMap` are exported from `src/pano` and `src/map` and pick the Google or mock implementation at runtime. Mock panorama: a generated placeholder that shows the target. The Google panorama component never hands a position to the rest of the app. Mock map: a plain rectangle where a click maps linearly to a position inside the bounds.

**Backend seam** (`VITE_BACKEND`):

```ts
type GameSettings = { movement: Movement; timeLimitS: number | null; rounds: number };
type MapInfo = { slug: string; name: string; description: string; bounds: Bounds; scaleM: number; locationCount: number };
type GameHandle = { gameId: string; map: MapInfo; settings: GameSettings };
type RoundInfo = { roundNo: number; totalRounds: number; target: PanoTarget; heading: number;
                   startedAt: string; deadline: string | null; totalScore: number };
type GuessResult = { roundNo: number; actual: LatLng; guess: LatLng | null; distanceM: number | null;
                     score: number; totalScore: number; finished: boolean };
type GameSummary = { gameId: string; map: MapInfo; settings: GameSettings; totalScore: number;
                     rounds: GuessResult[]; finishedAt: string };

interface GameApi {
  listMaps(): Promise<MapInfo[]>;
  startGame(mapSlug: string, settings: GameSettings, challengeSlug?: string): Promise<GameHandle>;
  getGame(gameId: string): Promise<GameHandle & { status: 'active' | 'finished' }>;
  getRound(gameId: string): Promise<RoundInfo>;          // current unanswered round
  submitGuess(gameId: string, roundNo: number, guess: LatLng | null): Promise<GuessResult>;
  reportBadLocation(gameId: string, roundNo: number): Promise<RoundInfo>; // swaps in another location
  getSummary(gameId: string): Promise<GameSummary>;
}
```

Failures are a `GameError` with a `code`: `unknown_map`, `unknown_game`, `invalid_settings`, `wrong_round`, `game_finished`, `game_not_finished`, `no_locations`. Settings are valid when `rounds` is 1 to 10 and `timeLimitS` is `null` or 10 to 600.

`localApi` runs entirely in the browser on the seed set and saves games to `localStorage` so a refresh resumes the game. `supabaseApi` (Phase 2) calls the RPCs below. Solo screens only ever talk to `GameApi`.

**Keys during a round:** Space or Enter presses the main button (guess, then next), R returns to the start, N faces north. Checkpoint and undo-move keys arrive in Phase 4.

**Routes:** `/about` credits and terms, `/` home, `/play` map and settings picker, `/game/:gameId`, `/daily`, `/c/:slug` challenge, `/streak`, `/leaderboards`, `/profile/:id?`, `/party` create or join, `/party/:code` lobby and match, `/ranked`, `/maps`, `/maps/new`, `/maps/:id/edit`, `/explore`.

**Visual identity.** Original, designed during Phase 1 with the frontend-design skill: a harbour-at-dusk palette (deep navy and teal, a pōhutukawa-red accent, warm sand neutrals), tokens in `src/ui/theme.css`, te reo place names used where they are the common name. The game screen is a full-bleed panorama with a small map that grows on hover or tap; the layout must be designed for this game rather than borrowed.

## Server design (Phase 2 onward)

Supabase Postgres with PostGIS (installed in the `extensions` schema). Tables and the functions holding the rules live in a private `app` schema that the Data API does not expose; row-level security is on for every table, with no policies. The API surface is a set of thin `SECURITY INVOKER` functions in `public` that call `SECURITY DEFINER` functions in `app` (each with `search_path = ''`, every PostGIS function and operator schema-qualified). Execute is revoked from `public` and `anon` and granted to `authenticated` explicitly, and functions are changed with `create or replace` so grants are never silently reset. Clients use only RPCs, sign-in and Realtime; they never read a table. Every visitor is signed in anonymously on first load; a trigger creates their `profiles` row with a generated nickname.

**Accounts (builder's call, owner may override).** Guest accounts are the default and are enough for every feature; a guest's progress lives in that browser. Phase 2 adds an optional "keep my progress" upgrade that links the guest to Google sign-in, which the owner enables with an OAuth client in the Supabase dashboard. Email sign-in is not offered because Supabase's built-in mailer is too limited without a custom mail service. "Signed-in player" elsewhere in this document means any player, guest or linked. If the Google identity already belongs to another account, the player is offered to switch to that account instead; accounts are not merged. A scheduled job deletes guest accounts that have been idle for 90 days and never finished a game.

**Tables.** `profiles(id, nickname, avatar, xp, rating, best_streak, created_at)`; `maps(id, slug, name, description, kind official|community, owner, bounds, scale_m, published, location_count, plays, likes)`; `locations(id, lat, lng, pano_id, heading, suburb_id, source, stale)`; `map_locations(map_id, location_id)`; `suburbs(id, name, local_board, geom)`; `games(id, player_id, map_id, mode classic|daily|challenge|streak, settings, challenge_id, status, total_score, current_round, created_at, finished_at)`; `game_rounds(game_id, round_no, location_id, started_at, guess_lat, guess_lng, guess_suburb_id, distance_m, score, guessed_at)`; `challenges(id, slug, creator, map_id, settings, location_ids, daily_date)`; `lobbies`, `lobby_players`, `matches`, `match_rounds`, `match_guesses`; `ranked_queue`, `rating_history`; `badges`, `profile_badges`; `explorer_progress(player_id, suburb_id, best_score)`; `map_likes`; `friendships`.

**Solo and shared RPCs.** `list_maps`, `start_game(map_slug, settings, challenge_slug)`, `get_game`, `get_round`, `submit_guess(game_id, round_no, lat, lng)`, `get_summary`, `report_bad_location(game_id, round_no)`, `leaderboard(map_slug, movement, period)`, `get_daily()`, `create_challenge(map_slug, settings)`, `challenge_results(slug)`, `start_streak(map_slug)`, `submit_streak_guess(game_id, lat, lng)`, `get_profile(id)`, `set_nickname(nickname)`. Return shapes match the `GameApi` types in snake_case.

- **Daily challenge.** One per Auckland calendar day (`Pacific/Auckland`), created on first request: map `auckland`, movement `move`, 180 s, five rounds. One attempt per player. A daily streak counts consecutive days played.
- **Challenge links.** A creator picks a map and settings; the server fixes five locations and returns an 8-character slug. Anyone with the link plays the same five, once. The results board is visible to the creator and to anyone who has finished.
- **Suburb Streak.** Endless rounds; the player pins a spot, the server finds the suburb containing the pin; the streak ends on the first wrong suburb. Best streak is stored on the profile.
- **Leaderboards.** Best classic total per player, per official map and movement setting, for all time, this week and today.
- **XP and levels.** Finishing any game awards `floor(total_score ÷ 100)` XP, a multiplayer match awards 100 plus 100 for a win. `level = floor(sqrt(xp ÷ 50)) + 1`.
- **Badges.** Awarded inside the RPC that completes the condition: first game, a perfect 5,000, a 20,000+ game, 7-day daily streak, suburb streak of 10, first multiplayer win, first published map.
- **Explorer medals.** Best round score per suburb per player: bronze 2,500, silver 4,000, gold 4,750.

**Live multiplayer.** A lobby has a 6-character join code (letters and digits without `0 O 1 I`), a host, a mode, a map and settings. RPCs: `create_lobby`, `join_lobby(code)`, `leave_lobby`, `update_lobby` (host), `set_ready`, `set_team`, `start_match` (host), `get_lobby_state`, `get_match_state`, `match_guess(match_id, lat, lng)`, `match_tick(match_id)`, `send_reaction`, `rematch`.

- **Notify, then fetch.** Every state-changing RPC calls `realtime.send` (from inside its definer function, because a failed send only raises a warning) on the private topic `lobby:<lobby id>` with a version number. A select policy on `realtime.messages` admits only members of that lobby, through a definer helper in `app`; an insert policy limited to presence lets members track presence; clients cannot broadcast. Sends are transactional, so a failed RPC notifies nobody. Clients then call `get_lobby_state` or `get_match_state`, which return a snapshot safe for that player: during guessing it shows who has guessed but not where; after the round it shows every pin and the answer. Clients also refetch every 5 seconds as a fallback, and use Realtime presence for online dots.
- **Ticks.** `match_tick` is idempotent and callable by any player in the match. If the guessing phase is over (everyone still in has guessed, or the deadline passed) it resolves the round and starts an 8-second results phase; if the results phase is over it starts the next round or finishes the match. Clients call it when their local timer hits a deadline.
- **A player who disconnects** simply stops guessing and scores 0 for each round; the host role passes to the longest-present player if the host leaves the lobby.

Modes (names are ours):

| Mode | Players | Rules |
|---|---|---|
| Live Classic | 2 to 10 | Five rounds, 90 s default. Everyone guesses the same place. Highest total wins. |
| Duel | 2 | 6,000 health each. 60 s rounds; the first guess cuts the deadline to 15 s from then if that is sooner. The lower scorer loses `(score gap) × multiplier` health. Multiplier is 1 for rounds 1 to 4, then 1.5, 2.0, 2.5, rising 0.5 per round. First to 0 loses. |
| Team Duel | 2 to 6, two teams | As Duel with shared team health; a team's round score is its best member's. Countdown after the first guess is 20 s. |
| Last One Standing | 3 to 10 | 60 s rounds. The lowest scorer still in is eliminated each round (two per round while more than six remain). No guess ranks below any guess; ties go against the later guess. Last player in wins. |
| Suburb Survival | 3 to 10 | Three lives each. A pin in the wrong suburb costs a life. From round 6 the farthest pin also costs a life. Last player in wins. |

**Ranked duels.** `ranked_enqueue`, `ranked_status`, `ranked_cancel`. The queue pairs the closest-rated waiting players, widening the allowed gap the longer someone waits, then creates a Duel on `auckland` with movement `move`. Ratings start at 1,000 and use Elo with K = 32. Divisions: Bronze below 900, Silver 900 to 1,099, Gold 1,100 to 1,299, Platinum 1,300 to 1,499, Diamond 1,500 and up. The season board lists the top ratings among players with a ranked match in the current calendar month.

**Map maker.** A signed-in player creates a community map, clicks the map to add locations (the client confirms Street View coverage before saving; the server checks the point is inside `auckland` bounds, up to 500 per map), and publishes once it has at least five. Published maps are listed by plays or likes and can be played in any solo or party mode. Bounds and scale are the bounding rectangle of its locations, with a 2 km minimum diagonal.

**Friends.** Request by nickname, accept or decline, list friends, invite a friend to a lobby.

## Platform rules

Verified on 2027-01-01 by research with an independent check of each claim. They bind every phase.

**Google Maps Platform**
- Load with `@googlemaps/js-api-loader` version 2 (`setOptions`, `importLibrary`; the old `Loader` class throws). Libraries: `maps`, `streetView`, `marker`. Markers are the classic `google.maps.Marker` (deprecated, no removal date), which needs no map ID.
- Look up panoramas with `sources: ['google', 'outdoor']`, then accept a result only if its copyright is Google's and it has at least one link. `outdoor` alone lets through photo spheres and indoor imagery. Never give the viewer a bare position: look up, then show by panorama ID.
- A lookup that returns an unknown error is retried twice (it is also what a network blip looks like) before it counts as the provider being down. After `gm_authFailure` the API's methods do nothing, so calls are guarded.
- The guess map never offers Street View. Google's logo, copyright and terms links always stay visible; the address overlay and road labels are turned off, which the API allows.
- The site carries an About page stating that it uses Google Maps Platform and that using it is subject to Google's Terms of Service and Privacy Policy, with links. The site is for a general audience and is not directed at children.
- Billing: 5,000 panorama objects and 10,000 map objects are free each month; the key is restricted to the site's address and to the Maps JavaScript API. A per-day cap is set on the Maps JavaScript API quota once the owner's billing account allows it (a free-trial account cannot change quotas and cannot be charged). Google counts that quota in map loads and says a panorama is not one, so the cap may not limit Street View: a billing budget alert is the backstop.

**Supabase**
- Use the publishable key. Sign every visitor in anonymously: anonymous users get the `authenticated` role with an `is_anonymous` claim, and unsigned Realtime connections are cut after 24 hours.
- Anonymous sign-ins are limited to 30 an hour per address by default; the owner raises this in the dashboard. There is no automatic clean-up of guest accounts, hence the scheduled purge.
- Realtime on the free plan: 200 connections, 100 messages a second and 2 million a month, counting one per receiving client. Messages stay in the database for 72 hours.
- A free project pauses after about a week without activity. The site must keep working without the server (solo play falls back to the in-browser backend with a notice), and a daily scheduled health check calls a cheap RPC.
- The built-in mailer sends two emails an hour to team members only, so the game has no email features.

## Phases

Each phase ends with passing tests and a deploy to the live site.

1. **Solo core.** Scaffold, CI and deploy; core rules; road-sampled seed set; `localApi`; providers (Google and mock); game screen; home and play picker; visual identity; about and credits page.
2. **Accounts and shared play.** Supabase project, schema, RPCs, `supabaseApi`; candidate pool, owner-only verification page and suburbs; saved games, leaderboards, daily, challenge links, Suburb Streak, profiles, XP, badges.
3. **Live multiplayer.** Lobbies and the five modes, reactions, reconnect.
4. **Competitive and creation.** Ranked duels, map maker, explorer medals, friends, phone layout, accessibility and polish.

## Left to the builder

Component breakdown inside each feature, exact copy, badge art, animation, SQL internals, nickname generator, index choices, and anything else not pinned above.

## Verification

- Unit tests for distance, scoring, seeded random, the game state machine and mode rules, with a fixture table that the TypeScript and SQL scoring functions must both reproduce.
- Integration scripts that drive the RPCs with simulated anonymous players: a solo game, a challenge, a duel to completion, a four-player Last One Standing match, a ranked match with rating change. These run against the real Supabase CLI local stack (in the build container through a private Docker daemon pulling from Docker Hub; in CI on the runner's Docker), never against the live project, so real leaderboards stay clean. Most tests drive Postgres directly as the `authenticator` role, setting the role and JWT claims per transaction; a few go through `supabase-js` end to end for sign-in, RPC and Realtime. Every broadcast has a test that asserts on `realtime.messages` or on a subscriber. The live project gets migrations and a read-only smoke check.
- Supabase security and performance advisors clean after each migration.
- Playwright on mock providers: a full solo game, a two-browser duel, a party lobby, at desktop and phone sizes.
- The owner plays one real game with Street View on the live site after adding the Google key.
