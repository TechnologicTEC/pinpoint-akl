# Dispatch context (binding)

Project: Pinpoint AKL, an original street-view guessing game for Auckland. Phase 2 (a Supabase server with guest accounts, saved games, leaderboards, daily, challenge links, Suburb Streak, profiles and an owner-only location pool page) has been built task by task against a written contract, with the client tested only on fakes. Your task is the first time the real client meets the real (local) server. Expect to find integration defects: that is the point of the task.

- Read the plan's "Global Constraints" and "RPC contract" sections (docs/superpowers/plans/2027-01-01-phase-2-accounts-shared-play.md).
- The local Supabase stack: `npm run stack:up` (a private Docker daemon under $HOME/.pinpoint-stack is probably already running with the stack up; the script is safe to repeat). It writes .env.stack at the repository root of the checkout you run it in. Server tests: `npm run test:server`. You are the only agent using the stack.
- Chromium is preinstalled: run Playwright with PW_CHROMIUM_PATH=/opt/pw-browsers/chromium. Never download a browser. Pass `--trace off`.
- Follow the existing e2e conventions in e2e/solo.spec.ts and playwright.config.ts (desktop and phone projects, screenshots into e2e/screenshots, which is git-ignored).
- Server fixtures live in server-tests/fixtures.ts and helpers.ts (pg pools, makeAdmin, loadSuburbs, seedPool, resetPool). Global setup may import them. seedPool gives overlapping maps more than perMap (auckland contains all); to leave `waiheke` under 150 you need to seed per map yourself or delete after seeding: add an option to the fixture if needed.
- The mock panorama shows its target in `data-target`; for server games that is {"panoId":"mock-<lat>,<lng>"} with the fixture's ids.
- The Phase 1 suite (playwright.config.ts) must build with VITE_BACKEND=local explicitly, so it can never reach a server.
- When a spec fails because the product is wrong (client and server disagree on a name or shape, a page mishandles a real response, a flow dead-ends), fix the product at its root in the smallest way, add or adjust a unit or server test that pins the fix, and list every such fix in your report with file and reason. If a fix would change the RPC contract or needs a design decision, do not guess: report it in concerns and mark the spec `test.fixme` with a comment.
- Known soft spots worth exercising: a game whose id is a UUID but belongs to another browser; the challenge page refetching after a game; the daily summary's link; Suburb Streak's reload of a finished game; the leaderboards page when only some maps are online; the pool page's claim, Load suburbs (real 284 features over HTTP through PostgREST, in batches of 40, within the 8 s statement timeout), and a run that saves batches.
- For the offline spec, abort requests to the stack's API origin with page.route before the page loads.
- The admin spec's one-time code: global setup inserts sha256 hex of a fixed test code into app.admin_claims with a far expiry; each project (desktop, phone) needs its own code because a code is used up.
- Tests in the two projects run against one database at once: never assert on global counts (leaderboard length); assert on the presence of this test's own nickname or rows. Give each test its own browser context (a fresh guest).
- CI: the `server` job in .github/workflows/ci.yml already brings the stack up and runs the server tests; add the Playwright install (`npx playwright install --with-deps chromium`) and `npm run test:e2e:server -- --trace off` to it.
- View the screenshots your run saves of each new page at both sizes and fix anything plainly broken (overflow, overlapping controls, unreadable text); describe what you saw in the report.
- The gate for this task is the whole list in the brief's Step 3.
- Commit only inside your working directory, on its current branch. Never push.
