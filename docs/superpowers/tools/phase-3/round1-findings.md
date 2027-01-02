# Phase 3, round 1: what the per-task reviews left open

Every task ended with a clean review. These are the minor findings, the points reviewers could not verify, the implementers' concerns and the one ruling, by task. The whole-project review triages them (this file is its `minorsFile`); Task 9 should read the lines marked for it.

## Task 1: Lobbies, broadcast and Realtime policies

Tests as reported: lint clean, 867/867 unit tests, build ok, 206/206 server tests (seven full runs in a row), output pristine

- T1 minor: [Minor] `server_now` is the transaction start, so it is stale after waiting for the lobby lock (supabase/migrations/20270102000100_lobbies.sql:314)
- T1 minor: [Minor] The delete trigger breaks the lock order the file header promises (supabase/migrations/20270102000100_lobbies.sql:272)
- T1 minor: [Minor] The reaction test does not pin the payload to `player_id` and `kind` only (server-tests/realtime.test.ts:144)
- T1 minor: [Minor] No test isolates the membership half of the presence insert policy (server-tests/realtime.test.ts:220)
- T1 not verified by the reviewer: Test results (206 server, 867 unit, lint, build) come from the report only; I did not re-run them. Confirm in the controller's own gate.
- T1 not verified by the reviewer: Whether the hosted project's Realtime version accepts these `realtime.messages` policies and behaves like the local stack. Check at release, when the migrations are applied.
- T1 not verified by the reviewer: Lobby activity does not update `last_seen_at`, so multiplayer-only guests can be purged after 90 days. Check that Task 2 updates it when a match finishes.
- T1 not verified by the reviewer: `scripts/stack/wait-ready.mjs` can reportedly return before Realtime is stable after a reset. Only `realtime.test.ts` works around it; check before Task 9's end-to-end tests.
- T1 implementer concern: Edited server-tests/games.test.ts, which is not in the file list. Its test allowed players to execute only app functions with a public wrapper; the brief's app.can_use_topic must be executable, so it is now the one exception.
- T1 implementer concern: app.lobbies has an extra column, created_by. The 20-a-day limit needs it because host_id changes when hosts leave.
- T1 implementer concern: host_id and created_by are deliberately not foreign keys: with them, one purge deleting several players could fail entirely. Task 2's match tables can meet the same failure if remove_member updates rows with keys to app.profiles.
- T1 implementer concern: Deleted profiles leave through a before-delete trigger on app.profiles that calls app.remove_member, so Task 2's replacement of that function also runs for purged players. It must not call app.uid().
- T1 implementer concern: scripts/stack/wait-ready.mjs can report Realtime ready just before it restarts. I left it unchanged and made realtime.test.ts wait for a lasting connection; Task 9's end-to-end tests can still hit this.
- T1 implementer concern: Task 4's clean-up must keep lobbies for at least 24 hours after they are made, or the daily limit stops counting them.
- T1 implementer concern: Lobby activity does not update last_seen_at, and the guest purge counts only solo games. A multiplayer-only guest can be purged unless finishing a match updates last_seen_at.

## Task 2: Match engine and Live Classic

Tests as reported: Final gate: lint clean, 867/867 tests, build ok; test:server 255/255, including 3 new limit tests that failed before the fix. The first npm test run had 1 flaky failure in an untouched client test.

- T2 minor: [Minor] A one-round match in which nobody guesses makes everyone a winner with 200 XP and first_win (supabase/migrations/20270102000200_matches.sql:396)
- T2 minor: [Minor] A guess in flight when a bad location is swapped is scored against the new location (supabase/migrations/20270102000200_matches.sql:750)
- T2 minor: [Minor] The guess-versus-tick race test depends on a 500 ms wall-clock margin (server-tests/matches.test.ts:350)
- T2 not verified by the reviewer: XP for eliminated players: the plan defines "still in" as not eliminated and not left, but end_match pays 100 XP to eliminated players too. Classic cannot show this; confirm the intended reading before Task 4.
- T2 not verified by the reviewer: Task 3 must replace app.start_round to set the multiplier, because none of the five mode functions runs when a later round starts. Check that the Task 3 dispatch says so.
- T2 not verified by the reviewer: result is null in phase over when a match ends during round 1, though the contract says result is set in over. Check that Tasks 5, 7 and 8 handle null there.
- T2 not verified by the reviewer: The reported lint, unit, build and server test passes were not re-run; they come from the implementer's report.
- T2 implementer concern: Added beyond the brief: for 3 s after a bad-location restart, reports from anyone but that restart's reporter are ignored. Clients auto-report together, so otherwise the good replacement would be swapped and marked stale. Genuine reports then can be lost.
- T2 implementer concern: XP wording is ambiguous: I give 100 XP to everyone who did not leave, including eliminated players. Confirm before Task 4.
- T2 implementer concern: Task 3 must also replace app.start_round to show the duel multiplier while guessing: none of the five mode functions runs at the start of a later round.
- T2 implementer concern: Replaced Task 1's app.leave_before_delete and added table app.match_reports, neither named in the brief. Without the former, a purge taking two players of one match aborts on a foreign key.
- T2 implementer concern: If a map runs short of locations between rounds, the match finishes with places as they stand. mode_rank in Tasks 3 and 4 must cope with several players still in.
- T2 implementer concern: actual_suburb is filled only in survival and is null in other modes; the contract does not say. The client uses it only there.
- T2 implementer concern: Outside this task: purge_idle_guests ignores live matches, so a guest who plays only multiplayer is deleted with their XP 90 days after their last finished match.
- T2 implementer concern: fix round 1: Flaky test outside this task, left alone: the 'heading and the title' test in src/game/GameScreen.test.tsx failed 1 of 6 full npm test runs and 1 of 6 single-file runs. It probably asserts document.title before the effect sets it.
- T2 implementer concern: fix round 1: The fix edits this task's own unreleased migration, 20270102000200_matches.sql, not a separate file; no Phase 2 migration changed. Any database that already applied the earlier version needs a reset.

## Task 3: Duel and Team Duel

Tests as reported: lint clean, 867/867 unit tests, build ok, 278/278 server tests (23 new), output pristine

- T3 minor: [Minor] A departed player's guess still sets their team's round score (supabase/migrations/20270102000300_duels.sql:38)
- T3 not verified by the reviewer: Lint, npm test, build and the 278/278 server tests (including earlier tasks' tests) rest on the implementer's report; I did not re-run them.
- T3 not verified by the reviewer: Task 4, if it replaces app.start_round again, must keep storing the duel multiplier; check at that task's review.
- T3 implementer concern: Also replaced app.start_round (same signature), beyond the five mode functions: no mode function runs when a round is dealt, and the state must show its multiplier. Later migrations replacing start_round must keep this.
- T3 implementer concern: Plan is silent: a member who left the winning team is not a winner (placed after the others, no XP), matching Live Classic.
- T3 implementer concern: Plan is silent: in Team Duel, a guess made before its player left still counts for the team that round.
- T3 implementer concern: Damage amounts are the full round(gap x multiplier), not capped at remaining health. In Team Duel every losing member's guess row carries the team's damage.
- T3 implementer concern: Team Duel level on health after round 30: both teams win and winning_team is null, so the client must handle a finished team match without a winning team.

## Task 4: Last One Standing, Suburb Survival and lobby clean-up

Tests as reported: lint clean, 867/867 tests, build ok, 300/300 server tests (22 new), output pristine

- T4 minor: [Minor] The 'more than six' threshold is not pinned at its boundary (server-tests/elimination.test.ts:254)
- T4 not verified by the reviewer: Lint, unit, build and the 300 server tests passing with no warnings comes from the report; I did not re-run them.
- T4 not verified by the reviewer: Whether pg_cron schedules purge-old-lobbies on the hosted project; the guard only raises a notice on failure, so check cron.job after applying.
- T4 implementer concern: app.leave_match, an engine function outside the five mode functions, is also replaced in the new migration: in last_standing it sets eliminated_round when a player leaves. Survival leavers keep eliminated_round null, with left true.
- T4 implementer concern: Plan is silent, my reading: from round 6 every player without a guess counts as farthest, so each loses two lives and the farthest real pin loses nothing extra.
- T4 implementer concern: Plan is silent, my reading: if a Survival wipe-out round has no pins at all, the highest running total survives, then the earlier joiner.
- T4 implementer concern: purge_old_lobbies skips lobbies locked at that moment and sends no broadcast; the skip-locked behaviour has no concurrent test.

## Task 5: Party client plumbing

Tests as reported: lint clean, 937/937 tests, build ok, output pristine; main chunk +1.3 kB (useLobby not yet imported by any page)

- T5 needs a ruling: [Important] A reaction in flight silently drops a guess (src/party/useLobby.ts:247): `react` goes through the single-flight `act`, so it sets `busy`. A guess pressed, or auto-sent at the deadline, while `send_reaction` is pending returns early at line 194 with no error, and the player can lose the round. The brief's "every action sets busy" requires this. Fix, with plan owner's agreement: give `react` its own in-flight guard, leave `busy` alone, and add a guess-during-react test.
- T5 minor: [Minor] Immediate refetches are discarded while a fetch is in flight (src/party/useLobby.ts:113)
- T5 minor: [Minor] Every applied state restarts the 2 s re-tick delay (src/party/useLobby.ts:126)
- T5 not verified by the reviewer: Main chunk growth: report says 471.56 to 472.88 kB; not rebuilt. The diff keeps supabase-js dynamically imported, and only client.ts imports it.
- T5 not verified by the reviewer: RPC names and snapshot shapes against the actual server migrations (other track); checked only against the plan's contract.
- T5 not verified by the reviewer: Private-channel policy, presence and reconnect against a real Realtime server; tests use fakes. Check in Task 9.
- T5 not verified by the reviewer: PartyProvider is not mounted in main.tsx (outside this task's file list); check a later task adds it behind an online guard.
- T5 implementer concern: eslint.config.js, outside the file list, changed by one word: useParty added to allowExportNames beside useApi and useOnline, because lint rejects a hook exported next to its provider otherwise.
- T5 implementer concern: PartyProvider is not mounted: main.tsx is not in this task's files. The first page using useLobby must add <PartyProvider api={party}>. useParty() throws when the api is null, so keep it behind RequireOnline.
- T5 implementer concern: As the brief says, react() also sets busy, so a guess pressed or auto-sent while a reaction is in flight is ignored. Consider exempting react.
- T5 implementer concern: LobbyChannels gained a second member, playerId(), read from the session: createPartyApi(client, channels) has no other source for the playerId argument that open() needs.
- T5 implementer concern: Beyond the brief: an unfinished or failed tick is repeated after 2 s, since get_lobby_state never advances a match; a fetch answering not_in_lobby turns the view to failed.
- T5 implementer concern: The channel's first connection does not fetch (the brief says reconnects), so a change between join and subscription shows at the next 5 s poll.
- T5 implementer concern: realtime.ts was checked against real supabase-js only with a fake WebSocket, in an uncommitted script; it has not met a real Realtime server.

## Task 6: Create or join page and the lobby

Tests as reported: lint clean, 1041/1041 tests, build ok, e2e 17/17, output pristine; announcements not tried with a real screen reader

- T6 minor: [Minor] Start and team refusals show only a generic message (src/features/party/modeText.ts:48)
- T6 minor: [Minor] Focus is lost when the page frame is remounted (src/features/party/PartyPage.tsx:112)
- T6 minor: [Minor] Keyboard changes made while a request is in flight are silently dropped (src/features/party/LobbySettings.tsx:74)
- T6 minor: [Minor] Start gives no pending state and can lose focus (src/features/party/LobbyView.tsx:185)
- T6 minor: [Minor] Mode rules omit two rules players would want (src/features/party/modeText.ts:19)
- T6 minor: [Minor] Player list body not re-indented inside the new fragment (src/features/party/PlayerList.tsx:45-95)
- T6 not verified by the reviewer: Presence dots and "Reconnecting…" against a real Realtime channel; the implementer mocked the socket. Check in the Task 9 end-to-end run.
- T6 not verified by the reviewer: Focus rings, 44 px targets and the /party and guest layouts: only the host 1280 px and team 390 px screenshots were viewed.
- T6 implementer concern: MatchScreen takes no props, per the brief. PartyPage owns useLobby, so Task 7 must pass the lobby down; a second useLobby call would join and subscribe twice.
- T6 implementer concern: No shared movement/time formatter existed, so I moved one into src/lib/format.ts and pointed ChallengePage.tsx at it (both outside the file list).
- T6 implementer concern: Also outside the list: updated App.test.tsx (nav order, PartyProvider) and added test fixtures in src/features/party/testState.ts.
- T6 implementer concern: The fifth nav link overflowed 640 px with a long nickname; AppLayout now uses a smaller gap and narrower nickname between 640 and 767 px.
- T6 implementer concern: Brief is silent: changing mode sets that mode's default round time; the create-party rate limit says to try again tomorrow, not 'Slow down a moment.'
- T6 implementer concern: 'Reconnecting…' appears only after a channel that had connected drops; one that never connects shows nothing, though the 5 s poll still updates.

## Task 7: Match screen and Live Classic

Tests as reported: Gate passed once: lint clean, 1126/1126 tests in 75 files, build ok, output pristine. Repeated party-folder runs fail intermittently on one PartyPage test, which also fails at FIX_BASE.

- T7 minor: [Minor] A failed dead-street report is silently dropped and never retried (src/party/MatchScreen.tsx:160)
- T7 minor: [Minor] 'Pin your best guess' stays on screen after the guess is in (src/party/MatchScreen.tsx:166)
- T7 minor: [Minor] No test for a player eliminated after the guess map has mounted (src/party/MatchScreen.test.tsx:228)
- T7 minor: [Minor] Last round's countdown uses wording the brief does not give (src/party/match/RoundResults.tsx:82)
- T7 minor: [Minor] A guess can wait behind a queued reaction (/home/user/wt/c/src/party/match/useRequests.ts:69)
- T7 not verified by the reviewer: Server returns match.players in the same order in every snapshot; player colours depend on it. Check the snapshot SQL ordering.
- T7 not verified by the reviewer: Layout at 390 px and 1280 px: screenshots are uncommitted. Controller should view them, including the reported clipped fourth scoreboard chip.
- T7 not verified by the reviewer: One billed panorama and map with real Google providers across a rematch; only mock views were exercised.
- T7 implementer concern: Unlisted files touched: PartyPage.tsx and its test (props, screen kept mounted behind the lobby, own chunk), GuessPanel.tsx (two optional props), LobbyView.tsx (LeaveButton exported), theme.css (eight player colour tokens).
- T7 implementer concern: A pin placed but not guessed when the clock runs out scores 0; solo play submits it. The brief does not ask for auto-submit, so it was not built. Worth a decision.
- T7 implementer concern: There is no Leave party control during play, only at the end of the match, as the brief reads.
- T7 implementer concern: Player colours follow the order of match.players, so the server must return players in the same order in every snapshot, including the final one.
- T7 implementer concern: After a classic match's last round the countdown reads "Final standings in N" instead of the brief's "Next round in N".
- T7 implementer concern: On a 390 px phone with four players and one marked away, the fourth scoreboard chip is partly cut off; the strip scrolls sideways.
- T7 implementer concern: fix round 1: Pre-existing flake, not fixed (outside the finding): PartyPage.test.tsx "makes the panorama once for a party" failed 4/15 party-folder runs at FIX_BASE, 5/15 now. Its setTimeout races the lazy MatchScreen import; send onChanged(2) after mock-pano appears.
- T7 implementer concern: fix round 1: Behaviour change: a reaction pressed while another request is in flight is now held and sent afterwards (latest press only), even into the next phase. Previously it was dropped.
- T7 implementer concern: fix round 1: One file added beyond the brief's list: src/party/match/useRequests.ts, which replaces the tracking code that was inside MatchScreen.tsx.
- T7 out of scope: PartyPage.test.tsx "makes the panorama once for a party" is flaky before and after this fix, per the implementer's report; its onChanged(2) timer can beat the lazily loaded match screen.

## Task 8: Mode panels: Duel, Team Duel, Last One Standing, Suburb Survival

Tests as reported: lint clean, 80 files 1159/1159 tests, build ok; screenshots of all four modes at 1280 and 390 px with no overflow or page errors

- T8 minor: [Minor] Round notes are live regions inserted with their content already in them (src/party/modes/DuelPanel.tsx:116)
- T8 minor: [Minor] Health bar falls from too high when damage is clamped at 0 (src/party/modes/DuelPanel.tsx:56)
- T8 minor: [Minor] First guesser's name can be wrong after a reload in Team Duel (src/party/modes/DuelPanel.tsx:73)
- T8 minor: [Minor] An eliminated player is told twice that they are watching (src/party/modes/StandingPanel.tsx:32)
- T8 minor: [Minor] Full-suite runs reported intermittent failures (src/game/GameScreen.test.tsx:906)
- T8 not verified by the reviewer: Server (not in this worktree): `started_at` precedes the 3 s lead-in and is reset by `match_report_bad`; otherwise `isHurried` misses or misfires.
- T8 not verified by the reviewer: Server: `result.guesses` omits players eliminated in earlier rounds, or they get repeat crosses; `eliminated` means eliminated this round.
- T8 not verified by the reviewer: Server: `life_lost` with several no-guessers, or the survival rescue, matches the client's inferred "farthest pin" label.
- T8 not verified by the reviewer: Screenshots at 1280 px and 390 px, the Chromium animation check, and the lint, test and build results rest on the report alone.
- T8 implementer concern: Touched unlisted files: MatchHud.tsx (accent clock), matchText.ts (isHurried helper), Scoreboard.tsx (strike-through for eliminated players). RoundResults.tsx needed no change.
- T8 implementer concern: 'farthest pin' is inferred: farthest guess with life_lost from round 6. Several no-guessers all get the label; confirm against Task 4's tie rule.
- T8 implementer concern: Eliminated players see both 'You’re out. Watching the rest.' and MatchScreen's existing 'You’re watching this round.' I left the latter, outside this task's remit.
- T8 implementer concern: After a reload with two team guesses already in, the named first guesser is the first in match order; the snapshot does not say who was first.
- T8 implementer concern: When damage exceeds remaining health, the bar falls from health plus amount, which overstates the earlier value.
- T8 implementer concern: Flaky under full-suite runs, untouched files: one GameScreen title test and one RouteErrorPage test each failed once; later runs passed 1159/1159.

## Task 9 (end-to-end tests and README)

- T9 minor: `chooseSetting` can return while the lobby is still busy, so the next choice is silently dropped (e2e-server/helpers.ts:329).
- T9 minor: the README's Last One Standing and Suburb Survival summaries misstate the rules (README.md:108).
- T9 minor: the live checklist never returns to the lobby between Live Classic and the Duel (README.md:145).
- T9 implementer concern: the deciding round has no results screen in any mode; the match jumps straight to final standings, hiding round scores, last damage and who went out. (Controller ruling: it gets its results phase, as the spec says.)
- T9 implementer concern: the duel spec lasts two rounds, so the round 5 multiplier is not covered end to end.
- T9 implementer concern: a pin placed but not submitted is held only in the page and is lost on reload.
- T9 implementer concern: scripts/stack/wait-ready.mjs now needs Realtime to stay connected for 2 s; the restart could not be reproduced in four resets, so the fix is unproven against it.
- T9 implementer concern: on desktop in the duel modes, the enlarged guess map covers part of the "<name> has guessed: N seconds left" line and the player strip. The clock stays visible.
- T9 implementer concern: the host's setting change is dropped if the previous one is still saving (also under Task 6).
