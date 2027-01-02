# Phase 4 per-task findings

Minor findings, points reviewers could not verify and implementer concerns, by task. The whole-project review triages them (its `minorsFile`); Tasks 13 and 14 read them.

## Task 6: Editor map and crosshair (clean)

- T6 minor: [Minor] Google place markers have no accessible name (src/map/GoogleMap.tsx:146)
- T6 minor: [Minor] New mock place discs use hard-coded hex colours (src/map/MockMap.tsx:265)
- T6 minor: [Minor] Result map also runs the keyboard-focus tracker (src/map/GoogleMap.tsx:299)
- T6 minor: [Minor] Report records an intermittent failure in an unrelated test (src/app/RouteErrorPage.test.tsx:36)
- T6 not verified by the reviewer: Real Google map: marker look, crosshair visibility over pale roads, its alignment with getCenter, and Google's own keyboard element triggering the focus handlers. Only the fake covers these; include in the live checklist.
- T6 not verified by the reviewer: Place markers and mock discs are not keyboard targets (and under 44 px). Confirm Task 7's PlaceList selects a place by keyboard and drives selectedId.
- T6 not verified by the reviewer: Lint, unit, build and e2e results were taken from the report and not re-run.
- T6 implementer concern: Intermittent: RouteErrorPage.test.tsx 'explains a failed load... takes the focus' failed once under load, then passed 6 full runs. That file also exits 1 on untouched baseline under heavy parallel load.
- T6 implementer concern: Google editor map and guess-map crosshair are tested only against the fake; no Google hosts here, so their look on a real road map is unseen.
- T6 implementer concern: `disabled` blocks both picking and selecting places; the brief does not say. Task 7 should check that suits published maps.
- T6 implementer concern: Place markers cannot be selected by keyboard; Task 7's page needs its own way, such as a list of places.
- T6 implementer concern: Added src/map/controls.tsx and useKeyboardFocus.ts (shared crosshair, centre button, focus tracking), beyond the brief's listed files.
- T6 implementer concern: The mock editor also has the 'Put a place at the centre' button (picks at the crosshair). The mock guess map has no crosshair, as its arrows move the pin.

## Task 7: Map pages and playing community maps (clean)

- T7 minor: [Minor] Keyboard focus drops when unpublishing a map with under five working places (src/features/maps/EditMapPage.tsx:174)
- T7 minor: [Minor] Save or publish response overwrites text typed while it was in flight (src/features/maps/useMapDraft.ts:184)
- T7 minor: [Minor] "See the street" again does not return to the place after walking away (src/features/maps/EditMapPage.tsx:59)
- T7 minor: [Minor] Leaderboards page still keeps its own movement names (src/features/leaderboards/LeaderboardsPage.tsx:14)
- T7 minor: [Minor] Button styles copied by hand onto links (src/features/maps/CommunityMapCard.tsx:12)
- T7 not verified by the reviewer: Real Google editor map and Street View were not exercised; check click, centre button, pin and See the street with a real key.
- T7 not verified by the reviewer: Real Phase 4 server behaviour (profile.rating present, map.online for own maps, stale flag, invalid_name) needs Task 14 end-to-end tests.
- T7 not verified by the reviewer: Screenshots, 44 px sizes and no sideways scroll at 360 px rest on the report; later fixes were not re-shot.
- T7 not verified by the reviewer: Lint, unit, build and e2e results are taken from the report; not re-run.
- T7 implementer concern: LeaderboardsPage.tsx still has its own copy of the movement names, though the brief wants every page on MOVEMENT_LABELS. It is outside this task's files; the words match today.
- T7 implementer concern: Touched beyond the brief's list, inside folders the File Map gives this task: new play/SentMapCard.tsx and maps/testMaps.ts, and an optional maker line in play/MapCard.tsx.
- T7 implementer concern: The server's invalid_name doesn't say which field is wrong. The page blames the field that changed; if both changed, it names both under Name.
- T7 implementer concern: Making a challenge keeps its own rate_limited text, because that server limit counts challenges, not games. Playing a challenge shows the brief's wording.
- T7 implementer concern: "Try an official map." also shows for streaks and challenges already on an official map, as the brief words it. It reads oddly there.
- T7 implementer concern: The publish button's test id is map-publish for a draft and map-unpublish once published. Task 14's end-to-end tests need to know.
- T7 implementer concern: Not seen with real Google maps, Street View or a running Phase 4 server. Small layout fixes made after the screenshots were unit-tested but not re-shot.

## Task 8: Mark and step-back keys, and the solo result screens (clean)

- T8 minor: [Minor] Returning to a mark without having moved records a step that does nothing (src/game/useTrail.ts:86)
- T8 minor: [Minor] Z and C still fire while a button or link has the focus (src/game/useGameKeys.ts:46)
- T8 not verified by the reviewer: 'Change map' only sends router state {mapSlug}; StreakPage does not read it at this head. Confirm Task 7 (plan line 477) does so after merge.
- T8 not verified by the reviewer: Real Google panorama: whether getPov/getZoom at pano_changed still give the previous panorama's view, and no stray pano_changed follows setPano. Check manually with a key.
- T8 not verified by the reviewer: Layout at 360x640, 390x844 and 1280: five round rows reachable, both HUD signs clear of the clock, icon buttons 44 px. Rests on the implementer's screenshots.
- T8 not verified by the reviewer: Live match screen has no Z/C or trail wiring yet; confirm Task 9 passes undoSignal, markSignal and onTrailChange and uses ViewControls.
- T8 implementer concern: Streak "Change map" sends { mapSlug } in router state to /streak, but StreakPage (Task 7's file) does not read it yet, so the same map is not chosen until it does.
- T8 implementer concern: "Step back" uses aria-disabled, not disabled: losing focus on the last step would let the next Enter press Guess. Tests must check aria-disabled; jest-dom's toBeDisabled will not match.
- T8 implementer concern: A new round on the same street is recognised by its target being a new object. PanoView callers must keep target stable within a round and fresh per round. Both game screens do today.
- T8 implementer concern: Streak badges stay in the sticky footer, because e2e-server/streak.spec.ts expects them inside streak-summary. Only the solo summary moved them into the scrolling part.
- T8 implementer concern: src/data/candidatesFile.test.ts ("keeps the first 2,000 points at least 60 m apart") timed out at 5 s once in several full runs. This task does not touch it; the final gate passed.
- T8 implementer concern: Not checked against real Google panoramas, which are unreachable here: pano_changed behaviour is tested with a fake only. The streak summary was not viewed in a browser.
- T8 implementer concern: Roadside is shared, so live-match results and final standings now also fade above their footer. MatchScreen has no Z or C until Task 9 wires the new props.

## Task 9: Ranked page and ranked match (clean)

- T9 minor: [Minor] Two narrow paths leave a queue place behind with no cancel (src/features/ranked/useRankedQueue.ts:171)
- T9 minor: [Minor] Leaving /ranked can pull the player back into a match from another page (src/features/ranked/useRankedQueue.ts:213)
- T9 minor: [Minor] Eliminated players hear different words from those shown, and some notes twice (src/party/match/matchText.ts:153)
- T9 minor: [Minor] `aria-labelledby` on a paragraph, where ARIA prohibits naming (src/features/ranked/RankedPage.tsx:31)
- T9 minor: [Minor] "Back to your match" repeats the primary link-button class string (src/features/ranked/RankedPage.tsx:143)
- T9 not verified by the reviewer: Real ranked server: `ranked` topic events, `ranked_enqueue` leaving a finished lobby ("Find another match" relies on it), draw and void shapes. Check after merge with track s.
- T9 not verified by the reviewer: Layout, focus rings and 44 px targets at 1,280, 390x844 and 360x640: rely on the implementer's screenshots; Task 13 should re-check.
- T9 not verified by the reviewer: Whether real Google Maps raises `provider_down` from the panorama in each phase of a ranked match; only the mock was exercised.
- T9 implementer concern: Never run against a real ranked server: the migration is not in this checkout, so everything is built on the RPC contract and fakes.
- T9 implementer concern: Files beyond the task's list, all in src/party/: modes/LiveNote.tsx (new), modes/HealthBar.tsx, modes/SurvivalPanel.tsx, match/LeaveParty.tsx, match/testMatch.ts.
- T9 implementer concern: My choice, worth a second opinion: if a match was made just as the player leaves /ranked, it opens anyway, since they would otherwise lose it unseen. Elsewhere the site does not bring players back.
- T9 implementer concern: Find another match goes straight to /ranked and relies on ranked_enqueue leaving the finished lobby, as the contract says. Confirm once Task 4 is merged.
- T9 implementer concern: reportDown is also retried once after 2 s when the connection loses it. The brief asks that only for dead-street reports.
- T9 implementer concern: At 360 x 640 with two long nicknames, signs and health bars cover the top half of a round, and the final standings show one row before scrolling. Left for Task 13.

## Task 10: Friends, invitations and the inbox (clean)

- T10 minor: [Minor] Pressing Decline makes the Accept button show the busy spinner (src/features/friends/FriendsPage.tsx:260)
- T10 minor: [Minor] A friend request that arrives live is not announced (src/app/AppLayout.tsx:52)
- T10 minor: [Minor] FriendsPage and InboxProvider are barely tested together (src/features/friends/FriendsPage.test.tsx:816)
- T10 minor: [Minor] Invitation sentence reads "on West. and 2 more" (src/online/InboxNotice.tsx:36)
- T10 not verified by the reviewer: Screenshot claims (no sideways overflow or covered controls at 1,280, 390 and 360 px, and header fit at 1,024 px with a 20-character nickname) need a visual check.
- T10 not verified by the reviewer: Refusal codes from friend_answer, friend_invite and friend_request, and the inbox events, against Task 5's SQL; tests use fakes only.
- T10 not verified by the reviewer: Report's lint, test, build and e2e results were not re-run.
- T10 implementer concern: PlayerList.tsx is listed under Modify, but no behaviour in the brief needs it; left unchanged.
- T10 implementer concern: Added a footer "Friends" link as the keyboard way into /friends. A header link is the controller's call.
- T10 implementer concern: Untested against the real Phase 4 friend functions; built to the RPC contract with fakes.

## Task 11: Keep my progress with Google, and the profile page (clean)

- T11 minor: [Minor] The code exchange is counted inside the first call's 8 s limit (src/online/client.ts:170)
- T11 minor: [Minor] A 'taken' outcome for an already-kept player offers a switch with no button (src/features/profile/AccountCard.tsx:90)
- T11 minor: [Minor] Division display names are defined twice (src/features/profile/ProfilePage.tsx:25)
- T11 not verified by the reviewer: Real auth server redirects: confirm a player's cancel arrives as `error=access_denied` without `error_code`, and an already-used Google account as `error_code=identity_already_exists`.
- T11 not verified by the reviewer: Real auth server with manual linking off: confirm `linkIdentity` returns code `manual_linking_disabled`, and that the hosted redirect allow list has the exact site address.
- T11 not verified by the reviewer: No migration at this head returns `is_guest`. Confirm the server's version becomes false after linking, including when the exchange failed.
- T11 not verified by the reviewer: Report's lint, 1447 unit tests, build, 17 e2e tests and +3.2 kB chunk figure were not re-run.
- T11 implementer concern: Extra file src/online/accountApi.ts holds the API implementation: the react-refresh lint rule lets account.tsx export only components and useAccount. Types, provider and hook are in account.tsx as briefed.
- T11 implementer concern: Not tested against real Google or a real auth server. The trips were run in a browser with real supabase-js and every server and Google address faked.
- T11 implementer concern: The brief left the value for '#error=access_denied&error_code=x' as an ellipsis. I chose { error: 'x' }, which ends as 'failed': a player's own cancellation should carry no error_code. That is from memory of the auth server, unchecked.
- T11 implementer concern: Errors returned from Google follow the same note rule as codes: with no note, or one over an hour old, nothing is announced, though the address is still cleaned.
- T11 implementer concern: Signing out or switching in one tab leaves other open tabs showing the old nickname until reloaded, because they pick up the new session without being refused.
- T11 implementer concern: createRpcClient's second argument is now an options object ({ onAnswer, before, onNewPlayer }) instead of the positional onAnswer. Its only caller was src/api/index.ts.

## Task 12: Explore page (clean)

- T12 minor: [Minor] "N of M suburbs found" can exceed M, or read complete when it is not (src/features/explore/medals.ts:43)
- T12 minor: [Minor] Choosing from the table can scroll the focused button out of view (src/features/explore/ExplorePage.tsx:161)
- T12 minor: [Minor] Map keyboard commands are not stated anywhere (src/features/explore/SuburbMap.tsx:199)
- T12 minor: [Minor] Hovering the map writes into a live region (src/features/explore/ExplorePage.tsx:190)
- T12 minor: [Minor] Suburb file is projected twice on the main thread (src/features/explore/ExplorePage.tsx:138)
- T12 minor: [Minor] When the progress RPC fails, the page does not say what it is for (src/features/explore/ExplorePage.tsx:262)
- T12 not verified by the reviewer: Report says one GameScreen leave test failed in the pre-commit gate, unexplained, not tried at BASE. Controller should watch or reproduce it; this diff touches nothing under src/game.
- T12 not verified by the reviewer: Screenshot checks at 1,280, 390 and 360 px, 44 px sizes, medal fill contrast and drag/touch behaviour rest on the report. Real phone and screen reader were not tried.
- T12 implementer concern: Intermittent, unexplained: GameScreen.test.tsx 'leaving > works from the keyboard with " "' failed once, in the gate run just before the commit, which went in anyway. 9 later full runs passed. No src/game change; not tried at BASE.
- T12 implementer concern: 'Found' is read as having a medal. Medals in suburbs no longer playable count as found but not in the total, so '3 of 3' is possible with one left. A line on the page names those suburbs.
- T12 implementer concern: The map is one Tab stop, but its three zoom buttons are three more. Change this if the brief meant one stop for everything.
- T12 implementer concern: Path data is 246,206 characters against the 250,000 limit, so a more detailed suburb file could fail the test.
- T12 implementer concern: theme.css has no medal colours and is not this task's file, so medals.ts mixes the fills from existing tokens. Other tasks showing medals may want shared tokens.
- T12 implementer concern: Four small files beyond the brief's list, all in src/features/explore: mapView.ts, search.ts, MedalMark.tsx, useSuburbFile.ts.
- T12 implementer concern: For Task 14: map shapes carry data-suburb and data-medal. A medal cell's textContent is 'GGold' (hidden letter plus word), so match by accessible name or contains.
- T12 implementer concern: Loading and failure states were checked only in unit tests, not by screenshot. No real phone or screen reader was used. Drawing the map blocks for about 0.5 to 0.65 s at 4x CPU slowdown.

## Task 1: Phase 4 client plumbing (clean)

- T1 minor: [Minor] Late player-channel listeners get onStatus(true) synchronously, before subscribePlayer returns (src/online/realtime.ts:172)
- T1 minor: [Minor] invalid_name text explains only name rules, though descriptions raise the same code (src/features/party/modeText.ts:46)
- T1 minor: [Minor] Main bundle is within 1 kB of Vite's 500 kB warning (src/app/routes.tsx:4)
- T1 not verified by the reviewer: Header overflow at 360, 1,023, 1,024 and 1,280 px with a 20-character nickname: only the report attests it. Check screenshots if needed.
- T1 not verified by the reviewer: Lint, unit, build and e2e results are taken from the report; the suites were not re-run.
- T1 not verified by the reviewer: The shared player channel was tested only against a fake. Confirm against real Realtime in Tasks 9, 10 or 14.
- T1 not verified by the reviewer: /friends, /maps/new and /maps/:id/edit have no link yet, as the brief's header list omits them. Confirm Tasks 7 and 10 add keyboard-reachable entry points.
- T1 implementer concern: Main script is now 499.17 kB (was 494.52) and Vite warns above 500 kB. The next track to add a page will probably break the no-warnings gate. Lazy routes in src/app/routes.tsx would fix it, but no later track owns that file.
- T1 implementer concern: LeaveButton did exist in LobbyView.tsx, contrary to the dispatch context, with no confirm step; existing tests expect one click. I moved it as it was. The confirm step stays in LeaveParty.tsx, unchanged, which still always goes to /party.
- T1 implementer concern: Touched one file outside the task's list: src/features/party/useLeaveParty.ts gained an optional second argument, to = '/party', which LeaveButton's to prop needs.
- T1 implementer concern: Beyond the brief: all subscribePlayer callers share one channel, because supabase-js allows only one per topic. A caller joining while it is up gets onStatus(true) before subscribePlayer returns. Tested against a fake channel only, not real Realtime.
- T1 implementer concern: unknown_player covers several cases (no such name, oneself, nothing waiting, not a friend), so its text is general: 'That player can’t be found.' Friends pages may want their own words.
- T1 implementer concern: main deploys on push, so if this is released before the later tracks land, the live header will link to 'Coming soon.' pages.

## Task 2: Limits, clean-up and explorer medals (clean)

- T2 minor: [Minor] Deletion test assumes an order that `id = any($1)` does not guarantee (server-tests/explorer.test.ts:253)
- T2 minor: [Minor] Community-map test cleans up only when it passes (server-tests/explorer.test.ts:290)
- T2 not verified by the reviewer: Full database does not yet refuse match starts. The plan assigns `need_room()` to Task 4's `app.begin_match`; check Task 4 does it.
- T2 not verified by the reviewer: Applying to a populated database and the reported 348 server tests were not re-run.
- T2 not verified by the reviewer: Whether pg_cron schedules both jobs on the hosted project; the guarded block only raises a notice. Check `cron.job` at release.
- T2 implementer concern: The brief's test title says "the three jobs so far", but with purge-old-lobbies there are four. The test is named and written for four.
- T2 implementer concern: start_match does not yet refuse a full database. The plan gives need_room() in app.begin_match to Task 4, so matches still start over 420 MB until then.
- T2 implementer concern: A guess in a live round that never resolves, because players leaving ended the match, earns no medal. This follows from recording only in resolve_round.

## Task 3: Community maps on the server (clean)

- T3 minor: [Minor] Open streaks, matches and swaps deal places from a map that is now a draft (supabase/migrations/20270103000300_community_maps.sql:393)
- T3 minor: [Minor] One dead panorama on a five-place map ends the match or streak early (supabase/migrations/20270103000300_community_maps.sql:379)
- T3 minor: [Minor] Daily limits can be reset by purging, and a recheck counts against the maker again (supabase/migrations/20270103000300_community_maps.sql:1259)
- T3 minor: [Minor] Profile best_score still counts community-map games, so a maker can show 25,000 (supabase/migrations/20270103000200_explorer.sql:265)
- T3 minor: [Minor] Republishing rescales games and challenges already open on the map (supabase/migrations/20270103000300_community_maps.sql:1318)
- T3 minor: [Minor] Reported test output includes an intermittent unhandled import error (src/app/RouteErrorPage.test.tsx:1)
- T3 minor: [Minor] New comment overclaims that a swapped-out place is never dealt (supabase/migrations/20270103000300_community_maps.sql:539)
- T3 not verified by the reviewer: Gate results (419 server tests, 1229 unit tests, lint, build) are taken from the report; I did not re-run them.
- T3 not verified by the reviewer: The upgrade over 20,000 existing locations and an open game is reported only; no test in the diff covers it.
- T3 not verified by the reviewer: Confirm `purge-maps` is in `cron.job` on the hosted project at release; the scheduling block downgrades failure to a notice.
- T3 implementer concern: Intermittent, not from this task: one of eight npm test runs failed with an unhandled 'Failed to fetch dynamically imported module' from src/app/RouteErrorPage.test.tsx, though all 1229 tests passed.
- T3 implementer concern: Beyond the brief's list: app.start_match now also goes through app.playable_map, so a party cannot start a new match on an unpublished or deleted map. Task 4 must build on this definition.
- T3 implementer concern: Beyond the brief's list: new nullable column app.locations.added_by, so the 1,000-places-a-day limit also counts places that were removed again.
- T3 implementer concern: plays is counted in app.settle_match, not app.end_match, because matches settle there since Phase 3's fix wave. Only community maps are counted; official maps stay at 0.
- T3 implementer concern: If a place on a five-place map goes stale, four remain and app.deal_locations stops dealing (the rule of five as written). The current round is replaced, but a running match or streak then ends early.
- T3 implementer concern: The blocked-word rule joins words, as written, so innocent descriptions such as 'Finish it here' are refused with invalid_name.
- T3 implementer concern: A profile's best_score still counts five-round games on community maps, because the rules do not mention it. A maker can show 25,000 from their own map.
- T3 implementer concern: browse_maps pages start at 1 (the contract does not say), and anything lower returns page 1. Task 7's client must ask for page 1 first.
- T3 implementer concern: Republishing a map with different bounds changes scale_m for games and challenges already open on it, so later rounds score on the new scale.

## Task 4: Ranked duels on the server (clean)

- T4 minor: [Minor] A party member who is only watching a running match cannot enqueue (supabase/migrations/20270103000400_ranked.sql:843)
- T4 minor: [Minor] pair_ranked tries the rival's move lock instead of taking both in id order (supabase/migrations/20270103000400_ranked.sql:791)
- T4 not verified by the reviewer: Test and build results (475 server tests, 1229 unit tests, clean lint and build) are the implementer's claim; I did not re-run them. Controller: confirm from CI or the saved output.
- T4 not verified by the reviewer: The manual upgrade check, a party duel in progress across `supabase migration up`, is not in the diff. The new columns do have defaults or are nullable. Controller: repeat it before release.
- T4 not verified by the reviewer: match_guess now refuses a guess with `round_over` within 1 s of a restarted round. Controller: check that the match screen then refetches and lets the player guess again.
- T4 implementer concern: pair_ranked only tries the rival's lock_moves and gives up until the next heartbeat, instead of waiting as the brief says. Waiting deadlocks when a queued player joins the party the caller is leaving; shown by test.
- T4 implementer concern: rate_match is called from app.settle_match, where matches are settled since Phase 3's fix wave. app.end_match and app.leave_match needed no change; leaving after the deciding round is tested for ranked and party duels.
- T4 implementer concern: My ruling: leaving a ranked match before anyone has guessed moves both ratings, so nobody can dodge an opponent for free. It still pays no XP or first_win, following the Phase 3 no-guess rule.
- T4 implementer concern: Edited tests outside the task's list (matches, duels, explorer, communityMaps, games): server_now is now clock time, guesses are refused for 1 s after a restart, and profiles gained rating and division.
- T4 implementer concern: The player-topic subscription test is in server-tests/realtime.test.ts, beside its sign-in and subscribe helpers, not in ranked.test.ts.
- T4 implementer concern: streak.test.ts failed once: today's daily pointed at locations resetPool had removed, depending on file order. It predates this task. Reproduced, and fixed in fixtures.ts.
- T4 implementer concern: As the rules are written, a losing player can void two matches a day by reporting Street View down.
- T4 implementer concern: app.rating_history has no clean-up and grows by two rows a match.

## Task 5: Friends, invitations and the inbox on the server (clean)

- T5 minor: [Minor] friend_answer treats a null p_accept as a decline (supabase/migrations/20270103000500_friends.sql:407)
- T5 minor: [Minor] An invitation stays in the inbox after the two stop being friends (supabase/migrations/20270103000500_friends.sql:432)
- T5 minor: [Minor] 30 s invite limit also blocks a different member of the same party (supabase/migrations/20270103000500_friends.sql:493)
- T5 not verified by the reviewer: Migration over a populated database was not exercised (reset only). It adds empty tables and replaces functions, so check at release when applying to the hosted project.
- T5 implementer concern: app.lobby_invites has one column beyond the brief, `ended boolean not null default false`: deleting a dismissed or ended invitation would also have lifted the 30 s limit.
- T5 implementer concern: The 30 s invitation limit also holds per party: a second member inviting the same friend within 30 s gets rate_limited, because the primary key (lobby_id, to_id) keeps only one sender.
- T5 implementer concern: server-tests/games.test.ts is outside the task's file list; its exact profile shape needed the four new profile fields.
- T5 implementer concern: When a decliner asks later, they become friends at once if the sender's request still shows as waiting; if the sender took it back, it becomes a new request. The brief left this open.
- T5 implementer concern: The three new realtime.test.ts tests pin behaviour that already existed, so they passed before the migration and have no RED.
- T5 implementer concern: The migration was applied by database reset only, not on top of a populated database. It adds new tables and replaces functions, touching no existing rows.

## Controller notes after merging every track

- Intermittent tests seen by the controller and other tasks, to diagnose and fix at the root in Task 13 (do not just retry): server-tests/matches.test.ts "solo and live reports share the ten a day: a live report is the tenth, and no other counts" failed once in four full `npm run test:server` runs on merged phase-4 (passes alone); src/app/RouteErrorPage.test.tsx "explains a failed load… takes the focus" and an unhandled "Failed to fetch dynamically imported module" from that file under load; src/data/candidatesFile.test.ts "keeps the first 2,000 points at least 60 m apart" timed out at 5 s once; one GameScreen test failed once under load (name not recorded).
- Gate on merged phase-4: lint clean, 1,868 unit tests, build 489 kB with no warning, 512 server tests. Neither end-to-end server suite has met the Phase 4 pages yet.

## Task 13: Phone layout, accessibility and polish (clean)

- T13 minor: [Minor] Health bar names are now truncated on wide screens too (src/party/modes/HealthBar.tsx:36)
- T13 minor: [Minor] Keyboard walk does not check focus visibility on controls that disappear when pressed (e2e-server/keyboard.ts:33)
- T13 minor: [Minor] Auto-scroll can push the round heading and mode note out of sight (src/game/Roadside.tsx:260)
- T13 not verified by the reviewer: deploy.yml and ci.yml have not run on GitHub. Watch the first run: commit.txt 404 must deploy, and a failed browser job must upload artifacts.
- T13 not verified by the reviewer: Gate results were not re-run. After the last edits the other server e2e specs were not run; run the full test:e2e:server.
- T13 not verified by the reviewer: Step 4: the report says only 'most' screenshots above 360 px were viewed. I spot-checked four; review the rest.
- T13 not verified by the reviewer: Layout checks of match results run inside the 8 s results phase; confirm they are not flaky on slower CI runners.
- T13 not verified by the reviewer: Real Google maps, Street View, Google sign-in, real phones and screen readers were unavailable; keep them on the live checklist.
- T13 implementer concern: deploy.yml and ci.yml have not run on GitHub. is-older.sh is tested on a throwaway repository; the workflow steps are only checked as text. The first deploy will find no commit.txt on the live site and will deploy.
- T13 implementer concern: Files beyond the brief's list: e2e-server/screenCheck.ts, e2e-server/keyboard.ts, e2e/layout.spec.ts, src/party/match/Strip.tsx, a commit.txt plugin in vite.config.ts, one README line. New dev dependency @axe-core/playwright, as briefed.
- T13 implementer concern: On phones, health bars now cut long names and team member lists to one line and hide 'of 6,000' (still read out). Full names show in the results and standings.
- T13 implementer concern: Load failures on ranked, explore and friends now read 'Your rating/medals/friends didn’t load.' in place of their earlier sentences, because LoadFailed gives every page the same wording.
- T13 implementer concern: Explore's 'N of M suburbs found' now counts only playable suburbs, which reverses a Task 12 choice. Medals elsewhere still count in the medal totals and are named on the page.
- T13 implementer concern: Intermittent tests were diagnosed and fixed at the root: GameScreen, RouteErrorPage, candidatesFile and matches.test.ts. 25 runs of the first three under CPU load then passed.
- T13 implementer concern: Not checked: real Google maps and Street View, Google sign-in, real phones and screen readers, and a drawn or void ranked match in the browser.
- T13 implementer concern: No client/server mismatch was found and no migration was changed. Remaining per-task minors, such as the ranked queue's two paths without a cancel, are left for the whole-project review.
- T13 implementer concern: The CI server job's time limit went from 20 to 30 minutes, as the layout spec adds about 1.5 minutes here.
- T13 implementer concern: fix round 1: A player far down a long list now starts with the round heading and the mode's note (who is out, duel damage) scrolled off above; one scroll up shows them.
- T13 implementer concern: fix round 1: The full test:e2e:server suite (59 passed) ran just before a last lint-driven refactor of src/game/Roadside.tsx; afterwards only the layout, party and duel specs were re-run.

## Task 14: End-to-end tests and owner guide (clean)

- T14 minor: [Minor] The 'no Google button' assertion can pass before the page has acted on the settings answer (e2e-server/account.spec.ts:417)
- T14 not verified by the reviewer: README names of Supabase pages (Usage, Database size, SQL Editor, Authentication) and Google console wording need checking against the live dashboards.
- T14 not verified by the reviewer: Gate results, mutation check, screenshots and the take-down command run are implementer claims; I did not re-run them.
- T14 not verified by the reviewer: Report notes set_map_bounds can give a zero-width map when all places share one longitude; outside this diff. Controller should triage it.
- T14 implementer concern: Touched src/features/party/LobbyView.tsx and its test, outside the file list: Start is now aria-disabled while the lobby is busy, when presses are ignored. chooseSetting had nothing else to wait for.
- T14 implementer concern: The brief names no file for the keys scenario. It is in e2e-server/explore.spec.ts, to stay within the listed files.
- T14 implementer concern: For up to 15 s after a tab is closed, its player can still be paired (the plan's rule). The closed-tab test waits 16 s first; without that wait it fails.
- T14 implementer concern: Found by reading, not fixed: a community map whose places share one exact longitude and span over 2 km gets zero-width bounds, so the sample map cannot place a pin on it.
- T14 implementer concern: README names for Supabase dashboard pages and Google console wording could not be checked from here. Real Google sign-in, maps and Street View were not exercised; they are in the live checklist.
- T14 implementer concern: I looked at new screenshots at 1,280 x 800 and 390 x 844 only. For 360 x 640 and 1,440 x 900 I relied on Task 13's look, and its layout spec passing at 360 x 640.
