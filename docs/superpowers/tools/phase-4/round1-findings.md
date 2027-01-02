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
