# Dispatch context (binding)

Project: Pinpoint AKL, an original street-view guessing game for Auckland. Phase 1 (browser-only solo play) is live. Phase 2 adds a Supabase server. You see only your task; other agents build other tasks in parallel in other checkouts, so touch only the files your brief lists.

- Besides "Global Constraints", also read the section "RPC contract" in the plan file (docs/superpowers/plans/2027-01-01-phase-2-accounts-shared-play.md in your working directory) when you need to know what the server returns.
- Already merged in your checkout: the server migrations (supabase/migrations), the client plumbing (src/online/client.ts, src/online/supabaseApi.ts, src/api/hybridApi.ts, src/lib/onlineTypes.ts) and the app shell (src/online/OnlineProvider.tsx with useOnline, src/online/RequireOnline.tsx, routes and stub pages). Read the ones your task consumes before writing code.
- Unit tests use fakes only: `fakeApi` and `fakeOnline` from src/test/helpers.ts, and an OnlineProvider given the fake. No test opens a network connection or needs the local Supabase stack.
- UI: use the kit in src/ui (Button, Card, Alert, Select, SegmentedControl, ChoiceCard) and the tokens in src/ui/theme.css. Follow the look of the existing pages (src/features/home, src/features/play, src/features/about). This is the game's own design; it must not resemble another game's site. Copy is NZ English, plain and short.
- Accessibility: one h1 per page (Root focuses it on navigation), labelled controls, status changes announced with role="status" or an Alert, tables with proper headers, 44 px controls, visible focus.
- Chromium and Playwright are preinstalled. Never download a browser. For screenshots: build with VITE_MAPS_PROVIDER=mock, `npm run preview`, and drive Playwright from a script in your scratch directory (not committed). Because there is no server in that build, screenshot pages through a small throwaway harness or by intercepting the RPC calls with page.route; do not commit such code.
- Network from this machine is an allowlist; Supabase hosts and Google map hosts are not reachable. Never try to reach a hosted Supabase project.
- Commit only inside your working directory, on its current branch. Never push.

## Task 9 specifics

- Task 8 is merged in your checkout (useStartGame().start takes a challenge slug; Summary shows XP and badges).
- Dates: `dailyDate` is an Auckland calendar date string (YYYY-MM-DD). Show it as, for example, "Saturday 2 January" using Intl with timeZone 'Pacific/Auckland' applied to noon of that date, never the browser's zone.
- Clipboard: navigator.clipboard may be missing or refuse; the read-only field with the link is always shown to the creator, and Copy link selects it as the fallback. Confirm the copy with a status message.
- The results board is only fetched when the player may see it (creator, or myGame finished); a not_allowed answer shows nothing rather than an error.
- After finishing a daily or challenge game, the summary's link brings the player back to the page, which must refetch (no stale "Play" button).

## From the app-shell task

- RequireOnline has no page column of its own: put it inside your page's layout, under the h1.
- A test that renders App or AppLayout must wrap it in OnlineProvider (see src/app/App.test.tsx for the pattern).
- To run the Phase 1 end-to-end tests here: PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e -- --trace off
