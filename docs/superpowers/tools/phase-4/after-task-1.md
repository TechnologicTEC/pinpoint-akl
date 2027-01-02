
## What Task 1 left you (read before coding)

- Work is integrated on the branch `phase-4` (not `main`) until the release, so the live site never shows half of Phase 4.
- The Phase 4 pages in src/app/routes.tsx are fetched lazily through the `page(() => import(path), 'Name')` helper: keep each page a **named export with the name and file it has now**. A test that renders the whole App at one of those addresses must wait (`findByRole`), not assert at once. The controller owns routes.tsx; if you need a new route, say so in your report and do not add it.
- `src/party/LeaveButton.tsx` is the lobby's one-click leave control moved as it was (props `leave`, optional `to`, optional `label`); it has **no** confirm step. The confirm step is `src/party/match/LeaveParty.tsx`. `useLeaveParty(leave, to = '/party')`.
- `subscribePlayer` shares one Realtime channel among all callers (supabase-js allows one per topic). A caller that joins while the channel is already up gets `onStatus(true)` synchronously, before `subscribePlayer` has returned: do not use the returned unsubscribe, or anything set up after the call, inside `onStatus`.
- The shared error texts are general: `unknown_player` reads "That player can’t be found." and `invalid_name` explains only the name rules. A page that can do better for its own case (a description that is too long, asking yourself to be friends) uses its own wording.
- `/friends`, `/maps/new` and `/maps/:id/edit` have no link anywhere yet: the tasks that own those pages (7 and 10) add keyboard-reachable ways in from their own files (the header is the controller's; name the link you want there in your report).
- The main script is near Vite's 500 kB warning. Keep new code inside your lazily loaded pages; do not import a Phase 4 page's code from something that is loaded up front.
