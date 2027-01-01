# Dispatch context (binding)

Project: Pinpoint AKL, an original street-view guessing game for Auckland. Phase 1 (browser-only solo play) is live. Phase 2 adds a Supabase server. You see only your task; other agents build the other tasks in parallel in other checkouts.

- Besides "Global Constraints", also read the section "RPC contract" in the plan file (docs/superpowers/plans/2027-01-01-phase-2-accounts-shared-play.md in your working directory). It is the agreed interface between server and client; names and shapes there are exact.
- The design spec is docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md. Read only the parts your task needs.
- Network from this machine is an allowlist: npm, PyPI, GitHub, Docker Hub, *.amazonaws.com and *.googleapis.com work; Supabase hosts, Google map hosts and most other sites do not. Never try to reach a hosted Supabase project.
- Chromium and Playwright are preinstalled. Never download a browser. For screenshots: build with VITE_MAPS_PROVIDER=mock, `npm run preview`, and use Playwright from a script in your scratch directory (not committed).
- Commit only inside your working directory, on its current branch. Never push.

## Server tasks (track s)

- You are the only agent using Docker and the local Supabase stack. The stack uses fixed ports, so run one at a time and leave it running when you finish (the next task reuses it; images are cached after the first start, which pulls about 4 GB from Docker Hub).
- The working demo to port from is docs/superpowers/research/test-stack-demo/ (setup.sh, teardown.sh, wait-ready.mjs, bootstrap.sql, demo.mjs, supabase/config.jsonc, package.json). Research notes: docs/superpowers/research/2027-01-01-digest.md, sections `test-stack` and `supabase-facts` (read the CORRECTIONS and MISSED parts: realtime.send, operator qualification, grants reset by drop-and-recreate, socket path length).
- The gate for your task is: npm run lint && npm test && npm run build && npm run test:server. All must pass, with pristine output.
- Driving Postgres directly as `authenticator` (role and request.jwt.claims set per transaction) is how tests act as a player. `auth.uid()` reads the `sub` claim.
- On the hosted platform `postgres` is not a superuser. Write migrations that need no superuser: no `alter role`, no objects in schemas `auth` or `realtime` other than the one trigger on auth.users (which Supabase allows). Tables are owned by `postgres`, so definer functions owned by `postgres` pass row-level security.
- Migrations must also apply cleanly to an empty hosted project through the Supabase migration tool: plain SQL, no psql meta-commands, idempotent where cheap (`create extension if not exists`, `create schema if not exists`).
- Keep each migration readable: one section per table or function, a one-line comment on what each function is for. No dead code.
- Test data: tests share one database across files, so each test file creates its own users and does not assume empty tables unless it resets them itself.

## Task 3 specifics

- Tasks 1 and 2 are merged in your checkout. Read the migrations and server-tests/fixtures.ts first.
- The client-side rules these functions must mirror are in src/api/localApi.ts (getRound stamps the start; submit on a round never fetched starts it now; late means more than 2 s past the deadline; wrong_round and game_finished ordering). Match its behaviour where the plan is silent.
- `positionOf(pano_id)` in the tests parses the fixture's 'mock-<lat>,<lng>' id. Real panorama IDs are opaque; no SQL may parse them.
- Concurrency: lock the game row (`for update`) at the start of every function that changes a game.
- Scoring uses the map's scale_m and the location's own lat/lng. `distance_m` in results is a float; tests compare with toBeCloseTo.
- "Never dealt again until re-checked" for stale locations applies to every draw, in every game.
- XP and badges are awarded exactly once, when the last round is answered, inside the same transaction.
