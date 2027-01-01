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

Updated: 2027-01-01, during Phase 1.

- Phase 1 tasks 1 to 7 and 10 to 12 are merged to `main` and pass lint, tests and build. Tasks 8 (game screen) and 13 (seed sampling corrections) are being built; task 9 (end-to-end tests, README) follows, then the whole-branch review and release.
- Phases 2 to 4: not started; no plans written yet.
