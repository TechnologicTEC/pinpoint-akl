# Handoff notes

For a fresh session (or a person) picking this project up. Read this first, then the design spec.

## What this is

Pinpoint AKL (working title): an original street-view guessing game set only in Auckland, New Zealand. It is a game in an existing genre with its own name, look and wording; it must never imitate another game's branding, art or layout.

- Repository: https://github.com/TechnologicTEC/pinpoint-akl (public, work is pushed straight to `main`, no pull requests: the owner asked for that)
- Live site: https://technologictec.github.io/pinpoint-akl/ (GitHub Pages, deployed by `.github/workflows/deploy.yml` on every push to `main`)

## Documents

| File | What it is |
|---|---|
| `docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md` | The design. Binding. Includes "Platform rules" from verified research. |
| `docs/superpowers/plans/2027-01-01-phase-1-solo-core.md` | Phase 1 plan, 13 tasks. |
| `docs/superpowers/research/2027-01-01-digest.md` | Verified research: suburb data, local test database, Supabase and Google facts, genre mechanics. Read the parts for the phase you are planning. |
| `docs/superpowers/research/test-stack-demo/` | A working demo of the real Supabase CLI stack under a private Docker daemon, with a Node test that exercises sign-in, RPC, row-level security, PostGIS and Realtime. Start Phase 2's test harness from it. Keep the Docker exec root on a short path (containerd refuses socket paths over 104 characters). |
| `docs/superpowers/tools/sdd-task-runner.js` | The Workflow script used to build every task (see "How the work is run"). |

## Where things stand

See the "Status" section at the end of this file, which is updated at each handoff.

## Phases

1. Solo core (in-browser backend, real Street View when the key is present).
2. Accounts and shared play (Supabase: guest sign-in, saved games, leaderboards, daily challenge, challenge links, Suburb Streak, profiles, XP, badges; candidate pool and owner-only verification page).
3. Live multiplayer (party lobbies, Live Classic, Duel, Team Duel, Last One Standing, Suburb Survival).
4. Competitive and creation (ranked duels, map maker, explorer medals, friends, polish).

Each later phase needs its own plan written from the spec before any code (`docs/superpowers/plans/`).

## How the work is run

The owner uses the superpowers skills and asked for parallel agents. The loop that has worked:

1. Write the phase plan (writing-plans skill): tasks with exact files, interfaces, test assertions.
2. For each task, three small files in the plan's workspace (`.superpowers/sdd/<plan name>/`, git-ignored): `task-N-brief.md` (made by the subagent-driven-development skill's `scripts/task-brief`), `task-N-context.md` (what the brief cannot know: what exists, decisions, pitfalls) and `task-N-review-notes.md` (named checks for the reviewer).
3. Run `docs/superpowers/tools/sdd-task-runner.js` with the Workflow tool. Arguments: `skillDir` (the subagent-driven-development skill directory), `planRel`, `workspace`, `maxFixRounds`, `models` (`implement`, `review`, `escalate`) and `tracks`, each `{ key, dir, tasks: [{ n, name, model?, effort?, reviewModel? }] }`. Each track is a git worktree on its own branch; tasks in a track run in order; tracks run in parallel. For every task it runs an implementer, an independent reviewer of the diff, and fix rounds until the review is clean.
4. The controller (you) merges each track branch into `main`, runs `npm ci && npm run lint && npm test && npm run build`, pushes, looks at screenshots for anything visual, and keeps a ledger (`progress.md` in the workspace) of completions, rulings and deferred minor findings.
5. When all tasks are done: one whole-branch review on the most capable model, one fix wave, then release.

Practical notes:

- Tracks must touch disjoint files. Put tasks that share files in one track.
- Implementers that need to see the result (UI work) are told to build with `VITE_MAPS_PROVIDER=mock`, serve, and take Playwright screenshots. Chromium and Playwright are preinstalled on the build machine; never download a browser there.
- The owner hit an account usage limit once. Use `sonnet` for well-specified implementation and for reviews, `opus` for judgement-heavy work, and the session's own model only for final reviews.
- The owner asked that the controller hand over to a fresh session when its context reaches roughly 400 to 500 thousand tokens. Keep this file current so that is cheap.

## Decisions the owner made

- Imagery: Google Street View with the owner's key. The key is already in the repository secret `VITE_GOOGLE_MAPS_API_KEY`. The owner's Google Cloud account is on the free trial: it cannot be charged and cannot change quotas; the per-day cap is to be set when the account is upgraded.
- Hosting: GitHub Pages plus Supabase. The Supabase organisation is on the free plan with two active projects already. The owner chose to pause the project named `wardrobe` to make room for a new dedicated project in Sydney (`ap-southeast-2`). That has not been done yet, so the owner's other site stays up as long as possible: do it when Phase 2 is ready to deploy, and confirm with the owner in one line first, because the choice was made in an earlier session.
- No project report. Only the README.
- Work goes to `main` directly.

## What only the owner can do

- Done: created the repository, turned on Pages, added the Google key secret.
- Phase 2: in the Supabase dashboard, allow anonymous sign-ins and raise their hourly limit; later, a Google OAuth client and redirect address if "keep my progress" is built.
- When the Google free trial ends: upgrade the billing account and set the per-day cap on the Maps JavaScript API.
- After each release: play on the live site. Automated tests cannot reach Google's imagery hosts, so real Street View behaviour is only ever checked by the owner. The README lists what to look for.

## Build machine facts

- Outbound network is an allowlist. Reachable: GitHub (including release assets), npm, PyPI, apt, Docker Hub, `*.amazonaws.com`, `*.googleapis.com`. Not reachable: Supabase hosts, most Google map hosts, OpenStreetMap, LINZ. So server tests run on the local Supabase stack, and map behaviour is tested on mock providers.
- GitHub Actions results can be read without signing in: `https://api.github.com/repos/TechnologicTEC/pinpoint-akl/actions/runs`.
- The Supabase connector can create and migrate the hosted project. Treat the hosted project as production: migrations and read-only checks only.

## Status

Updated: 2027-01-01, end of Phase 1.

- **Phase 1 (solo core) is released.** All 14 tasks are merged to `main`; the whole-project review (three lenses, every finding independently verified) raised 19 findings, 18 were fixed in one fix wave and re-checked, and the rest are listed below as deferred. Gate at release: lint clean, 462 unit tests, build, 17 end-to-end tests on desktop and phone; CI and the Pages deploy are green.
- Not yet checked by anyone: real Street View on the live site. The owner was asked to play a game and report; the README has the list of what to look for. Expect the first real defects to come from there (panorama lookup results, fixed-view and no-moving locks, map sizing).
- **Phases 2 to 4: not started; no plans written yet.** Next step: write the Phase 2 plan from the spec's "Server design" and "Platform rules", the research digest, and the test-stack demo.
- First items for Phase 2's plan, carried over from Phase 1: make the deploy job depend on passing tests; rename `VITE_SUPABASE_ANON_KEY` to `VITE_SUPABASE_PUBLISHABLE_KEY`; add the candidate pool and owner-only verification page; fall back to the in-browser backend when the server is unreachable.
- The Google key's per-day cap, and whether it limits Street View at all, is untested: the owner's account is on the free trial.

## Phase 1 close-out

### Rulings made on the owner's behalf

Each says what was decided, why, and what it costs if wrong. They were reported to the owner at release.

- Ruling: parallel implementers are allowed across tracks with disjoint files in separate worktrees — the owner asked for parallel agents to finish quicker — costs merge work if a track strays outside its files.
- Ruling: deploy.yml ships in Task 1 and will fail until the owner enables Pages (Source: GitHub Actions) — keeps the plan order — costs a few red runs.
- Ruling: under the session's "ultracode" setting every substantive step runs as a Workflow (implement -> independent review -> fix loop, per task) on the session model; fix rounds use a fresh fixer carrying brief + report + findings because a workflow cannot resume a prior agent — costs a little re-reading per round.
- Ruling: Task 1's commit trailer names the model that did the work (Sonnet 5.6), left as is — accurate attribution — costs nothing.
- Ruling: locations are the game's own road-sampled coordinates; nothing Google returns is stored except panorama IDs; scoring uses our own coordinate; `resolvedActual` removed from the contract — Google's terms give no right to store returned coordinates — costs Task 11 rework of Task 4/5 code written before the research.
- Ruling: Tasks 10 (road-sampled seeds + suburb data), 11 (provider rules + answer contract), 12 (about/credits) added to the Phase 1 plan, run after tracks A-C merge and before Task 8 — research findings bind Phase 1 (terms, billing, imagery filter) — costs one more parallel round.
- Ruling: Task 8 mounts one PanoView, one GuessMap, one ResultMap for the screen's life — Google bills per panorama/map object — costs nothing.
- Ruling: Task 5's fix round set sources to [OUTDOOR] because brief and dispatch disagreed; Task 11 sets [GOOGLE, OUTDOOR] plus copyright and link checks per the amended spec — research showed OUTDOOR alone admits photo spheres — costs nothing further.
- Ruling: @fontsource-variable/overpass (OFL) accepted as the one typeface dependency (Task 7) — the dispatch allowed one — costs ~160 kB of font files in the bundle.
- Ruling: from here implementers and reviewers run on lighter models (sonnet for well-specified work and reviews, opus for GIS, provider and game-screen work, the session model only for the final whole-branch review) — the owner's usage limit stalled the project once — costs some depth per task; the review loop and final review remain the net.
- Ruling: Task 10's rule "drop anything with an access restriction" wrongly removed every one-way road (587 km) — the intent was private or closed roads — fixed by new Task 13, which also drops roads under construction and raises the quotas so at least 430 seeds come out for any random seed — costs one small extra task.
- Ruling: Task 8's key rule (ignore every key event inside the maps) made Space/Enter dead right after a pin is placed by clicking, the commonest flow — the rule was the controller's own wording and too wide — replaced in Task 14 by "ignore only when the target is an interactive control" — costs one small task.
- Ruling: Task 14 also adds a leave-game control, remembers provider failures outside the guessing phase, isolates the panorama's stacking context and makes the play picker's Start button sticky on phones; these resolve the matching deferred minors (T8 script-load failure, T8 stacking, T8 Shift, phone Start button).
- Ruling: Task 13 keeps roads with size or weight limits and drops permit-only roads, part-segment closures and the three deny-then-allow-cars segments — the brief's intent was "the public can drive here" and the edge cases total under 11 km — costs a handful of valid roads.
- Ruling: the final whole-branch review runs as three lenses (correctness, spec and platform rules, accessibility and UX), each finding adversarially verified, on opus rather than the session model — the owner's usage limit — costs some depth; one fix wave and one scoped re-review follow as the skill prescribes.

### Deferred findings

Real but left for a later phase. From the whole-project review (confirmed, judged not worth fixing before release):

- A second tab on the same timed game starts and loses rounds the player has not opened (src/game/useSoloGame.ts:95): When a forgotten tab's clock runs out, its submit gets wrong_round, and the recovery calls loadGame, then getRound, which stamps the next round's start. The player may still be reading the last result in the other tab. Simulated with a 30 s timer: round 2 had 9 s left before it was opened, then was recorded as no guess. Fix: after wrong_round from an expiry, show a 'continue' state and do not fetch the round.
- Deploy publishes main even when lint, unit or end-to-end tests fail (.github/workflows/deploy.yml:27): Deploy runs on every push to main, in parallel with CI, and only runs npm ci and the build. A commit that type-checks but fails its tests goes live. The README states this openly, so it is a known trade-off, but nothing enforces the 'look for a green tick' advice. Fix: run npm run lint and npm test before the build in the deploy job, or trigger Deploy from a successful CI run.
- "Change map" resets the player's map, movement and timer (src/features/play/PlayPage.tsx:33): Found by reading the code. The summary's "Change map" link goes to plain /play, where state always starts at All Auckland, Moving and timer Off. Someone finishing a 30-second Fixed view game who only wants another map must redo the settings, which sit below all eight map cards on a phone, and can easily start an untimed game by mistake. Pass the finished game's settings in the link's router state and use them as initial values.
- The round result screen has no way to leave the game (src/game/RoundResult.tsx:77): The sign with "Leave game" is removed outside the guessing phase, and the result panel offers only "Next round". To stop between rounds a player must start the next round, and its clock in a timed game, then choose Leave, or use the browser's Back button. Add a secondary "Leave game" link beside or below the main button.

From the per-task reviews, triaged by the whole-project review as fine to defer (task number first):

- T1: router created per mount, never disposed — App mounts once per page, so nothing accumulates in production.
- T1: no test for useApi without a provider or the placeholder api — The placeholder api is gone. The remaining guard is one simple throw.
- T2: formatDistance with negative, NaN or infinite input — Callers only pass haversine distances, and null is handled before the call.
- T2: environment pragma repeated in test files — Harmless. It keeps pure tests out of jsdom.
- T2: test locks in null guess with a bad scale throwing — No player effect. Map scales are always positive.
- T2: number seed and its string form give different sequences — Only string seeds are used, all from localApi.
- T4: index.ts reads window.localStorage outside localApi.ts — It only injects storage into localApi. No component touches storage.
- T4: duplicate submit of the final round gives game_finished — Still true, but requestForRound handles both codes, so the player sees the summary.
- T4: recovery from a storage failure overwrites storage with the memory copy — Needs two tabs and a storage failure that later clears. Only old local games are at risk.
- T4: startGame's no_locations guard has no test — Unreachable with the bundled maps, which each have at least 30 seeds.
- T5: loadGoogleMaps has no test of its own — Small wrapper. I checked that the installed loader allows a retry after a script error.
- T6: marker colours and pin path duplicated across providers — Cosmetic duplication. A mismatch would only affect the sample map.
- T6: resize re-centring untested against real Google — The growing guess map needs it, and the README live checklist covers it.
- T6: classic google.maps.Marker is deprecated — Still supported, with no removal date found. The replacement needs a Map ID.
- T6: mock click handler fallback for tests without layout — Affects only the sample map at zero size.
- T6: no centre mark on the Google guess map for keyboard players — Keyboard placing works and the pin shows where it landed. A crosshair is an improvement.
- T6: button stacking and Tab order checked only on a stand-in — Cannot be tested here. The README live checklist covers the keyboard pin.
- T7: late startGame resolution navigates after leaving — The local backend resolves at once. Fix it with the server backend in Phase 2.
- T7: Try again drops keyboard focus to the body — The local listMaps never rejects, so the button cannot appear in this phase.
- T7: 'Choose another map' alert stays after choosing another — That error cannot happen with the bundled maps.
- T7: unselected card outline 2.08:1, selected card loses focus halo — The stronger ring and tick mark the state, and the focus outline still shows.
- T7: Home imports its start hook from the play feature — Works. Move the hook when daily and challenge screens need it.
- T7: pin path duplicated in two components — Decorative drawing data with no behaviour attached.
- T7: keyboard test skips Space on start-game and the timer select — Both are native controls with browser keyboard behaviour.
- No crosshair on the Google guess map (repeat) — Same as the Task 6 item.
- T13: opposite one-way denials in two rules keep a closed road — Rare data case. A seed without imagery is swapped during play.
- T13: general denied with a car exception drops the road — Loses a few valid roads and harms no game.
- T13: hospital campus road and wharf deck seeds — The lookup rejects poor imagery and swaps the location. Check them on the live site.
- T8: unused default export of GameScreen — Harmless. The page components share the pattern, so clean them together.
- T14: remembered provider failure still starts the next round's clock — The game has stopped by then. At worst one timed round is lost on return.
- T14: display: contents may drop the settings region on narrow screens — The heading and controls keep their labels. Needs a check with a real screen reader.
- T9: Playwright config and spec not type-checked — Needs its own tsconfig for DOM types and bundler imports. CI runs the spec anyway.
- T9: CI e2e job keeps no screenshots on failure — Helps debugging only. The list reporter still names the failing step.
- T14: leave-game not available on the result screen — Browser Back works and the game is saved. Add a link in the next UI pass.
