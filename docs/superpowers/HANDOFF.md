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
| `docs/superpowers/plans/2027-01-01-phase-2-accounts-shared-play.md` | Phase 2 plan, 16 tasks, with the RPC contract. |
| `docs/superpowers/plans/2027-01-02-phase-3-live-multiplayer.md` | Phase 3 plan, 9 tasks, with the mode rules and RPC contract. All nine tasks are built and released. |
| `docs/superpowers/tools/phase-3/` | What the next steps of Phase 3 need: `task-9-context.md` and `task-9-review-notes.md` (copy them into the task-runner workspace), and `round1-findings.md` (every minor finding, unverified point and concern from Tasks 1 to 8: the review's `minorsFile`). |
| `docs/superpowers/tools/final-review-phase3.js` | The whole-project review workflow, already reworded for Phase 3. |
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

Updated: 2027-01-02, Phase 4 released (server migrations applied, merged to `main`). All four phases are out.

- **Phase 1 (solo core): released.** The owner has not reported on real Street View in a solo game, good or bad.
- **Phase 2 (accounts and shared play): released and set up.** The owner allowed anonymous sign-ins, claimed admin with the one-time code and ran the pool page to the end: the hosted database holds 19,517 verified locations (483 rejected), every one with a suburb, all eight maps online, 284 suburbs. So 20,000 free lookups four at a time went through without Google stopping the run. The owner has not yet reported on the live checklist (leaderboard, daily, challenge link, Suburb Streak).
- **Hosted server:** Supabase project `pinpoint-akl`, id `dxankznwlqezzfgdrrot`, Sydney, free plan. The owner's project `wardrobe` (`kfshdqiuwkjpeswvzrxy`) was paused with their consent to make room; only the owner decides when to restore it. The five Phase 2 migrations were applied from commit `a7307a2`: each through the connector's `apply_migration` with a `do` block that fetched the file from `raw.githubusercontent.com/TechnologicTEC/pinpoint-akl/<full commit sha>/supabase/migrations/<file>` with the `http` extension (`create extension if not exists http with schema extensions`, then `extensions.http_get(url)`), compared `md5(content)` with the local `md5sum`, and ran `execute content`; the extension was dropped afterwards. Do the same for later migrations: it keeps 80 kB of SQL out of the controller's context. So the hosted migration history holds the fetch blocks, not the SQL text. **An applied migration file is never edited: add a new file.** Security advisor: only the by-design "RLS enabled, no policy" notes. The performance advisor has not been run.
- `deploy/site.env` points the live site at the server (public values). Deploy runs only after CI passes on `main`. The build machine cannot open the live site (`technologictec.github.io` is not on its allowlist).
- **Phase 3 (live multiplayer): released.** Task 9 (party end-to-end tests, README) found no product defects. The whole-project review (`docs/superpowers/tools/final-review-phase3.js`, which now takes `rulings`) raised 25 findings, all confirmed; with six controller rulings and 13 triaged minors, 42 items went to one fix wave and all passed re-review; one follow-up fix (Suburb Survival states the lives really lost) went in after it. What was left is in `docs/superpowers/tools/phase-3/review-outcome.md`. Gate on the released commit `9729052`: lint clean, 1,229 unit tests, build, 321 server tests, 17 and 34 end-to-end tests.
- **Phase 3 on the hosted server:** the four migrations `20270102*.sql` were applied from commit `97290528b7d43e8230140e622498d9950fec591b` with the fetch-and-md5 technique (history names: lobbies, matches, duels, elimination). **They are now live: never edit them; add new files.** Checked afterwards: `cron.job` holds `purge-idle-guests` and `purge-old-lobbies`; both policies on `realtime.messages` exist; 19 tables in `app`; no `app` function is executable by `anon`; the `http` extension is dropped; 20,000 locations untouched. Security advisor: the by-design "RLS enabled, no policy" notes, "anonymous access" warnings on `realtime.messages` (by design: every player is a guest) and on Supabase's own `cron` tables, and leaked-password protection (the game has no passwords). The owner has not yet reported on the Phase 3 live checklist (README, "Party play").
- **Rulings made on the owner's behalf in Phase 3 (told to the owner at release):** a reaction never delays a guess; a pin placed but not confirmed is sent when the clock runs out; "Leave party" during a match; a match nobody guessed in is called off and pays nothing; party play counts as activity for the guest purge (and the purge never touches anyone in a lobby or with XP); the deciding round shows its results before the final standings (the spec's rule); when the host has been away 90 seconds any member can "Take over as host" (new RPC `claim_host`, lobby field `host_away`); one player can report a bad street at most three times a match; eliminated players who stayed keep their 100 XP; a member who left the winning team is not a winner; Team Duel level on health after round 30 is a draw for both teams.
- **Three unit tests were flaky and are fixed** (commit `03befe6`): summary title, "says that it is joining", "makes the panorama once". If CI goes red on a test, record its name here.
- One Deploy run (`7a4d810`) failed inside `actions/deploy-pages` with "Fetching artifact metadata failed": GitHub's side; the next push deployed.
- **Phase 4 (competitive and creation): released.** All 14 tasks of `docs/superpowers/plans/2027-01-03-phase-4-competitive-and-creation.md` were built on the branch `phase-4`, reviewed, and merged into `main` at the release. The whole-project review (`docs/superpowers/tools/final-review-phase4.js`) confirmed 22 findings; 21 items (with two controller rulings and three triaged minors) went to one fix wave and all passed re-review; two small follow-ups from the re-review were fixed after it. What was left (six confirmed-but-deferred items, the fixer's concerns, the triage) is in `docs/superpowers/tools/phase-4/review-outcome.md`; per-task minors are in `round1-findings.md` beside it. Gate on the released commit: lint clean, 1,929 unit tests, build (main script 490 kB, no warning), 518 server tests, 21 sample-view and 85 server end-to-end tests (13 skipped by screen size).
- **Phase 4 on the hosted server:** the five migrations `20270103*.sql` were applied from commit `12460fb5746d81d5559050cc5e3447ffe6845d0b` with the fetch-and-md5 technique (history names: limits, explorer, community_maps, ranked, friends). **They are now live: never edit them; add new files.** Checked afterwards: `cron.job` holds `check-room`, `purge-idle-guests`, `purge-maps`, `purge-old-games`, `purge-old-lobbies`; both `realtime.messages` policies go through `app.can_use_topic`; 29 tables in `app`; `anon` can execute only `ping`; `http` extension dropped; 20,000 locations untouched; database 29 MB. Security advisor: same by-design notes as Phase 3. Performance advisor (first run): only INFO notes, eight foreign keys without an index and 21 indexes not yet used (the site has had almost no traffic); nothing to do now.
- **Rulings made on the owner's behalf in Phase 4 (told to the owner at release):** those in the plan's "Rulings made while planning"; a community map is at least 1,000 m each way so a straight-line map is playable; the profile's best score counts official maps only; making or editing a map counts as activity for the guest purge; the five-meetings-a-day rule and the third-Street-View-failure rule are stated on the ranked page; maps cannot be made or edited on a deploy without a Google key.
- **Git rule from the owner (2027-01-02): no Claude attribution anywhere in git.** No Co-Authored-By, session link or "Generated with" lines; `.claude/settings.json` sets `"attribution": false`; on a fresh machine run `git config user.name "Technologic"` and `git config user.email "190151056+TechnologicTEC@users.noreply.github.com"` before committing (the cloud default author is "Claude"), and tell every agent the same.
- **Ninth official map `north` ("Hibiscus Coast and North"), added 2027-01-02 at the owner's request:** bounds -36.68, 174.45, -36.55, 174.86; migration `20270104000100_north_map.sql` applied to the hosted project from commit `b323e62e77972c886949695abe4b9dc0236049a8` (now live, never edit); 1,516 verified locations, no re-checking needed. It is not in the data scripts' `MAP_BOUNDS` (adding it would reorder candidates). Asked of the owner, not yet answered: whether to extend the whole game beyond Orewa and Drury (Warkworth, Wellsford, Pukekohe, Waiuku: new road and suburb data, appended candidates from ext_id 20001, owner re-runs the pool page, All Auckland's scale changes). Also only on All Auckland still: Kumeū, Huapai, Riverhead, Coatesville.
- **Waiting on the owner:** the Phase 3 and Phase 4 live checklists (README, "What to check on the live site"); they will play them when they have time. **The owner decided (2027-01-02) not to offer Google sign-in ("Keep my progress"):** the button stays hidden, nothing to set up; do not raise it again unless they ask.
- **Known and deferred (candidates for later work):** fresh guest accounts can feed a rating (cap daily gain from opponents with no XP); a renamed draft's name shows on old challenge links; the editor does not refetch places after a lost answer; repeated refusals in the editor are not re-announced; "Add friends" from a lobby has no link back; the spec's items listed in the plan's "Still deferred".
- **Handing over between sessions:** a session may not be allowed to start another one (`create_session` was refused once by the permission system, then the owner asked for the handover in words). A fresh session runs on a new machine: only what is pushed survives, so finish and merge the running round first, and keep what the next session needs under `docs/`, not in the git-ignored workspace.

## How a phase is built (what worked in Phase 2)

1. The task-runner workspace is git-ignored and does not survive a new machine. For each task write three files into `.superpowers/sdd/<plan basename>/`: `task-N-brief.md` with `bash <skill dir>/scripts/task-brief <plan> N <outfile>` (the skill dir is the `subagent-driven-development` directory under `/root/.claude/plugins/synced/…/skills/`; find it with `find / -type d -name subagent-driven-development`), `task-N-context.md` and `task-N-review-notes.md`. Examples of the last two are in `docs/superpowers/tools/examples/`. A brief holds only the task, so the context file must tell the implementer to read the plan's "Global Constraints" and "RPC contract" (and, for Phase 3, "Mode rules").
2. One git worktree per track under `/home/user/wt/<key>` on branch `track-<key>`, `npm ci` in each, then the Workflow tool with `scriptPath` `docs/superpowers/tools/sdd-task-runner.js` and args `{skillDir, planRel, workspace, maxFixRounds: 4, models: {implement: 'sonnet', review: 'sonnet', escalate: 'opus'}, tracks: [{key, dir, tasks: [{n, name, model?, reviewModel?}]}]}`. Phase 2 used `opus` for SQL tasks, the streak screen, the pool page and the end-to-end task, and `opus` reviews for the two most security-sensitive SQL tasks.
3. Merge each track into `main` with `--no-ff` (a `package-lock.json` conflict is settled by taking one side and running `npm install`), run the gate, push, and read the workflow result for concerns, `cannotVerify` notes and anything marked `needs_ruling`. Add what later tasks must know to their context files before launching them.
4. Whole-project review: `docs/superpowers/tools/final-review-phase3.js` for Phase 3 (`final-review-phase2.js` was Phase 2's; args for both: repo, scratch, minorsFile, reviewModel, fixModel, fixDir, chromium). The prompts describe one phase: for a later phase copy the file and rewrite the project description, the three lenses and the fixer's rules. Collect the minor findings and implementer concerns of every task into the `minorsFile` first. Reviewers share the local stack read-only; the experience reviewer found the shared stack empty last time, so seed it first (the `e2e-server` global setup does) and tell reviewers not to reset it.
5. Local stack: `npm run stack:up` (private Docker under `$HOME/.pinpoint-stack`; the first start pulls about 4 GB), `npm run test:server`, `npm run test:e2e:server` (on the build machine with `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`). Only one agent may use the stack at a time; the server tests reset its data. `stack:up` alone does not reapply edited migrations; `test:server` does.
6. GitHub Actions results without signing in: `curl -s "https://api.github.com/repos/TechnologicTEC/pinpoint-akl/actions/runs?per_page=4"`.

## Phase 2 close-out

### Deferred findings

Confirmed by the whole-project review and left for a later phase:

- Starting games has no limit, so a script can fill the free plan's database (supabase/migrations/20270101000500_streak.sql:121): start_streak and start_game (20270101000400_shared.sql:204) insert rows without any limit, while create_challenge allows 30 a day. A ten-round game took about 800 bytes, so roughly 600,000 starts fill 500 MB. Unfinished games of a player who has finished one are never purged. Fix: fail with rate_limited after a few hundred games in 24 hours per player, and later purge old unfinished games.
- An older commit can be deployed over a newer one (.github/workflows/deploy.yml:33): Found by reading. Each CI run on main triggers its own deploy of its own commit. CI runs are not ordered, and the server job's length varies. If two pushes come close together and the first one's CI finishes last, the live site goes back to the older commit until the next deploy. Fix: skip the deploy when head_sha is no longer the tip of main, or add a concurrency group to CI on main.
- The same time limit is '60 s' on the picker and '1 min' on the challenge page (src/features/challenge/ChallengePage.tsx:19): Choosing '60 s' on /play (PlayPage.tsx:27) and pressing Challenge a friend opens a page that says 'Round timer 1 min'. timeLimitLabel and the picker's labels are separate copies. Share one formatter. Shot: /tmp/claude-0/s/312654809097/scratchpad/review/ux/shots/small-challenge-made.png
- At 360 x 640 the XP and badges hide most of the final-score sign (src/game/Summary.tsx:88): Phase 2 put XP and a row for each new badge in the sticky footer. A strong first game earns three badges, leaving one of the five round rows visible above it. The sign does scroll (539 px of content in 384 px), but nothing shows that. Move the badges into the scrolling part, or join them on one line. Shot: /tmp/claude-0/s/312654809097/scratchpad/review/ux/shots/small-perfect-summary.png
- Map list that fails while the site is still connecting is never refetched (src/features/play/useMaps.ts:22): Found by reading. If list_maps fails or times out during the first connect but get_profile then succeeds, the status goes from connecting to online, not offline to online. /play then keeps its all-offline list while the site is online: wrong card notes, no challenge button. The window is narrow (slow first load). Fix: also refetch on connecting to online when the list came from the fallback.
- After a rejected session is replaced, the header keeps the old guest's nickname (src/online/client.ts:99): Found by reading. The new re-sign-in can create a new guest mid-visit, but OnlineProvider ignores report(true) while online, so the header shows the previous nickname until a page refreshes the profile or the site is reloaded, while leaderboards show the new one. Rare, and better than the old dead end. Fix: have the client signal a new sign-in and refetch the profile.
- Fixer note: The stale limit is per guest. Someone who makes many guest accounts can still wear a map down, slowed only by Supabase's limit on anonymous sign-ins (the README suggests 300 an hour per address).
- Fixer note: A classic, daily or challenge game that has used its three swaps and meets another dead panorama stops with the no-street message, and a reload does not get past it. For a daily, that is the player's one attempt. It should be rare.
- Fixer note: When a rejected session is replaced mid-visit the player becomes a new guest, and the header can show the old nickname until the profile is next fetched. The daily and streak pages fetch it on opening.

From the per-task reviews, triaged as fine to defer:

- T1: stack:down hides a failed stop — Developer convenience only; no effect on the site.
- T1 concern: blocked words match across spaces ("Its Hit" refused) — As specified; the player picks another name.
- T2: admin_recheck does not validate its input — Admin only; bad input raises an error or matches no rows.
- T2: locations saved before suburbs are loaded stay untagged — The pool page keeps Start disabled until all 284 suburbs are loaded.
- T2: gridPoints can loop forever — Test fixture only, and current inputs finish.
- T3: a bad location on a map under 150 cannot be swapped — Real maps hold far more than 150; rare once reports are capped.
- T3 concern: haversine_m of nulls gives about 20,015 km — Every caller checks the pin before calling it.
- T3 concern: report fails with no_locations under 150 — Same as the T3 minor on maps under 150.
- T4: a challenge keeps dealing a rejected location — Each player's round is swapped automatically; only comparability suffers, and that was ruled acceptable.
- T4: daily streak rule is narrowed for late or out-of-order finishes — Deliberate guard against farming daily_7; affects very few players.
- T4 concern: challenge_results returns every finisher — 3,191 entries gave 700 KB in 62 ms; fine at hobby scale. Cap it in a later phase.
- T5: a streak ends on a right answer when the map drops below 150 — Only happens if the pool is drained, which the report cap prevents.
- T5: five large outlines simplified to about 30 m — Display only, and keeps responses small.
- T5 concern: outlines over 500 points — Same as the T5 outline minor.
- T6: a session lost later is never re-established — Reloading the page recovers, and it is rare.
- T6: original error discarded when mapping to server_unavailable — Only makes diagnosis harder.
- T6: getRound panoId test only exercises the test's camelize — Real client is covered by the server end-to-end tests.
- T7: Try again drops keyboard focus — Small accessibility flaw; fits the Phase 4 accessibility pass.
- T7: narrow-screen menu stays open after focus leaves — Cosmetic; the menu can still be closed.
- T7: menu visibility has no committed test — Test gap only.
- T7 concern: jsdom applies no CSS — Same as the menu test gap.
- T7 concern: focus lost on Try again — Same as the T7 focus minor.
- T16: Node type reference exposes Node globals to app code — Type-check looseness only.
- T16: pool inherits the 60 m minimum segment length, undocumented — Documentation only.
- T16 concern: node types reference in the test — Same as the T16 type minor.
- T8: game hook imports a regex from hybridApi — Code placement only.
- T8 concern: exported UUID from hybridApi — Same as the T8 minor.
- T9: movement and time labels duplicated and disagree — Movement wording matches; only the time format differs slightly.
- T9: Auckland date tests cannot catch a lost timeZone — Test gap; the code sets the zone.
- T9: results board is not refetched on reload of a challenge — Revisiting the page refreshes it.
- T9: Daily page imports view code from the challenge page — Structure only.
- T9: Summary link copies button styling — Structure only.
- T9 concern: ChallengeView imported to avoid a new file — Same as the T9 structure minor.
- T13: browser tab reads "Solo game" during a streak — Cosmetic.
- T13: new-badges markup copied from Summary — Structure only.
- T13: router error printed by an unrelated test — Not reproduced; no effect on players.
- T13 concern: no verdict or outline after a reload — Only after reloading a finished streak; score and XP still show.
- T13 concern: tab title fixed per route — Same as the T13 title minor.
- T13 concern: one "No route matches" message in a test run — Same as the T13 router minor.
- T13 concern: a tie and a new best read the same after a reload — Wording only, after a reload.
- T10: load-with-retry logic written twice — Structure only.
- T10: network failure marks the nickname field invalid — The message is right; only the field's state misleads.
- T10: malformed player id shows "didn't load" — Only for hand-typed addresses.
- T10: shared date component lives in BadgeGrid — Structure only.
- T10 concern: non-UUID profile id message — Same as the T10 minor.
- T10 concern: badges for features that do not exist yet — The contract lists all seven; they arrive in Phases 3 and 4.
- T11: server lost during map load says boards open later, with no retry — Misleading but brief; the request timeout and a reload cover it.
- T11: MOVEMENT_OPTIONS duplicated from PlayPage — Structure only; the labels match.
- T11 concern: movement options duplicated — Same as above.
- T11 concern: unreachable listMaps reads as no open boards — Same as the first T11 minor.
- T12: a lookup that never settles stalls the run — Owner only; reloading carries on from the last save.
- T12: leaving and returning allows two runs at once — Saves are upserts, so the only cost is repeated free lookups.
- T12 concern: verifier tested only against a fake service — The build machine cannot reach Google; the owner checks it live.
- T14: owner test cannot be retried — Retries are off; each run resets the database.
- T14: e2e files are in no tsconfig — Running the tests still catches most mistakes.
- T14: helpers duplicate the Phase 1 spec's — Test structure only.
- T14: no-Start-button assertion can pass before render — The server refuses non-admins, and server tests pin that.
- T14 concern: daily test fails across Auckland midnight — A three-second window each day.
- T14 concern: e2e-server files not type-checked — Same as the T14 minor.
- T15: rebuild section omits that newer data will not reach a filled server — Documentation for a rare task.
- T15: "150 checked places" should say 150 with Street View — Wording; the pool page shows the true count.
- T15: "CI" used without explanation — Wording only.
- T15 concern: candidates are identified by file position — Matters only if the file is rebuilt after the pool is filled.
- CI: one unflagged flaky unit test run blocked nothing but could block deploys — Not reproduced; re-running the job clears it. Record the test name next time.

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
