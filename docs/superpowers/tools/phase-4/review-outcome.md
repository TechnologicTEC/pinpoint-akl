# What the Phase 4 whole-project review left

All 21 items sent to the fixer were fixed and the re-review found none open.

## Confirmed but not fixed in the wave (deferred)

- A draft's new name, description and bounds show to anyone holding an old challenge link (supabase/migrations/20270103000300_community_maps.sql:1273): The plan says a draft is seen only by its maker, and get_map obeys that. But challenge_json, handle_json, state_json and inbox_json print the live app.maps row. Reproduced: publish, make a challenge, unpublish, rename to 'Secret draft'; a stranger's get_challenge returns 'Secret draft' while get_map says unknown_map. Places stay hidden. Fix later by keeping the last published name and description for those shapes, or accept it as a ruling in the plan.

- Fresh guest accounts can still feed a rating: five a day per pair is no cap on the number of pairs (supabase/migrations/20270103000400_ranked.sql:788): Leaving before any guess still moves both ratings, so each new guest is worth up to five wins for two calls each. In a rolled-back run, 25 guests took one player from 1000 to 1526 (diamond) with no guess made; 40 gave 1601 and first place on the season board. Only Supabase's anonymous sign-in limit slows it. Not worse than looking panoramas up, so it can wait. Later: cap a player's daily gain from opponents with no XP.

- A place whose saving answer is lost stays invisible, and a second click is refused as too close to it (src/features/maps/useMapDraft.ts:113): If add_map_place succeeds but its answer is lost, or another tab adds a place, the editor's list is out of date. Clicking there again gives "within 30 m of another place on this map" with no such place shown. heed() fetches the draft again only for map_published and unknown_map. Fix: also fetch the places after server_unavailable, place_too_close or map_full from the server, without resetting the typed name and description as take() does.

- The third "Street View is down" report in a day costs rating with no explanation on screen (src/party/match/matchText.ts:140): From the third report in 24 hours match_report_down counts as leaving. The client reports by itself, so the player sees Google Maps fail, then "X won", "Left" beside their own name and "(−16)". They never chose to leave. The rule is only in the README. Fix: when a ranked match ends with the player marked left while still on the screen, say that a third Street View failure in a day counts as leaving, and mention it on /ranked.

- A repeated refusal in the map editor shows and says nothing new (src/features/maps/useMapDraft.ts:120): Refusals made before any check (too close, outside Auckland, map full) set the same text in the same alert. Of three clicks within 30 m of a place, only the first was announced; the others looked ignored. At 360 × 640 the message also starts at y 618, almost off screen. Fix: give each notice a key so that it is shown afresh, and scroll it into view. Screenshot: /tmp/claude-0/s/054952642704/scratchpad/review4/ux/shots/refused-small.png

- "Add friends" in a lobby leads out of the party with no link back (src/features/party/InviteFriends.tsx:98): The new link takes a host or guest from the lobby to /friends. Neither that page nor /party says they are still in a party: /party offers only "Start a party" and "Join". Only the browser's Back or the code returns them, and meanwhile the others see them as away. Fix: link back to the lobby from /friends when arriving that way. Screenshot: /tmp/claude-0/s/054952642704/scratchpad/review4/ux/shots/party-page-while-in-small.png


## Fixer concerns

- No RPC signature or shape changed. I edited two sentences in the plan's Rules (server) section: the 1,000 m minimum map side, and best_score counting official maps only.

- Finding 7: the page states the rule but cannot tell two players that they are barred from each other right now. That would need a new ranked_status field.

- Finding 5: the whole editor is blocked on sample views, so a maker cannot unpublish or delete a map from such a deploy either. /maps/new still creates a draft, and the editor then explains.

- Finding 6: the header still links to ranked, maps and explore on an older server. Those pages now say they are not available yet.

- Finding 21: after a reload while waiting, if the first status call fails, the page shows a load failure with Try again rather than a Stop button. Leaving the page cancels the place, and the server drops it after 15 s anyway.

- Finding 13: if live updates are blocked, an ended invitation can stay on screen for up to a minute, until the page next asks the server.


## New minor items found by the re-review

- [Minor] A friend request already announced is read out as new again on each return from a game (src/app/AppLayout.tsx:36): RequestNews remounts with the layout after a game or party. It starts from profile.friendRequests, which live inbox news never updates, then the inbox gives the higher count and it says 'New friend request.' again. Affects screen reader users with a pending request that arrived live. Fix: remember the last told count outside the component, or refresh the profile when the inbox count differs. Found by reading, not run.

- [Minor] On sample views /maps/new still creates a draft that its maker can then neither edit nor delete (src/features/maps/NewMapPage.tsx:98): The new guard covers only the edit page. On a deploy with no Google key the form takes a name, stores an empty draft on the real server, then lands on 'Maps can't be edited on sample views.' The guard also hides Delete map and Take off the list, so the draft stays until the site has its key or the purge runs. Fix: show the same notice in NewMapPage when mayFillPool(config) is false.


## Triage of per-task minors

- obsolete: T6: Google place markers have no accessible name — Each marker now has a title: the suburb name or 'Outside the suburbs'.

- defer: T6: new mock place discs use hard-coded hex colours — Sample map only; MockMap keeps its few map colours as named constants.

- defer: T6: result map also runs the keyboard-focus tracker — Still true in MapFrame, but it costs a few handlers and shows nothing.

- obsolete: T6: intermittent failure in RouteErrorPage.test.tsx — Task 13 reports it diagnosed and fixed at the root; I did not re-run it.

- obsolete: T7: focus drops when unpublishing a map with under five working places — Settings now moves the focus to its heading when the button shuts.

- obsolete: T7: save or publish response overwrites text typed meanwhile — sendText keeps the typed text when it changed since it was sent.

- obsolete: T7: 'See the street' again does not return to the place — The editor now counts each request in `asked`, so a repeat press is a new request.

- obsolete: T7: Leaderboards page keeps its own movement names — It builds its options from MOVEMENT_LABELS now.

- defer: T7: button styles copied by hand onto links (CommunityMapCard) — Still copied; tidy with the other link buttons by one shared helper later.

- fix-now: T8: returning to a mark without moving records a step that does nothing — toggleMark lacks the isSameSpot check that goTo has; one line, else Z appears dead once.

- defer: T8: Z and C still fire while a button or link has the focus — Same as R and N, and only text-taking controls need the letters. Reasonable behaviour.

- defer: T9: two narrow paths leave a queue place behind with no cancel — The server drops a silent player after 15 s, so the window is short.

- defer: T9: leaving /ranked can pull the player back into a match from another page — Deliberate: otherwise they lose a match unseen. Only happens when the pairing beat the cancel.

- defer: T9: eliminated players hear different words from those shown, some twice — Wording only; nothing is missing or wrong.

- obsolete: T9: aria-labelledby on a paragraph in RankedPage — The attribute is gone; the rating is plain text after its label.

- defer: T9: 'Back to your match' repeats the primary link-button classes — Still copied; no effect on players. Goes with the shared link-button helper.

- obsolete: T10: pressing Decline makes Accept show the spinner — Pending is now keyed 'accept <id>' and 'decline <id>'.

- defer: T10: a friend request that arrives live is not announced — The header count has text but no live region; requests are not urgent.

- defer: T10: FriendsPage and InboxProvider barely tested together — A test gap only, with no known fault behind it.

- obsolete: T10: invitation sentence reads 'on West. and 2 more' — Reworded to '2 more invitations are waiting.'

- defer: T11: code exchange is counted inside the first call's 8 s limit — Still true; a slow exchange shows the offline notice briefly and the next call recovers.

- fix-now: T11: 'taken' for an already-kept player offers a switch with no button — `told` still shows the 'You can switch to it' text when kept; treat it as 'failed' is treated.

- defer: T11: division display names are defined twice — Now three times (ranked, profile, friends); all agree and the divisions are fixed.

- obsolete: T12: 'N of M suburbs found' can exceed M — tally counts only playable suburbs as found.

- defer: T12: choosing from the table can scroll the focused button out of view — Showing the map is the point of the press; the focus is kept and the next key scrolls back.

- obsolete: T12: map keyboard commands are not stated anywhere — The map is described by a hidden line that names +, − and the arrow keys.

- defer: T12: hovering the map writes into a live region — Affects only somebody using a mouse and a screen reader together.

- defer: T12: suburb file is projected twice on the main thread — About half a second on a slow phone, once per visit.

- defer: T12: when the progress RPC fails, the page does not say what it is for — A retry button is there, and the explanation comes with the data.

- defer: T1: late player-channel listeners get onStatus(true) synchronously — No caller depends on the order, and it is covered by a test.

- defer: T1: invalid_name text explains only name rules — It now says name or description, and the map editor names the field itself.

- obsolete: T1: main bundle within 1 kB of Vite's 500 kB warning — Most pages are lazy routes now; the controller measured 489 kB with no warning.

- defer: T2: deletion test assumes an order id = any($1) does not guarantee — Test only; both orders pass the same assertions.

- defer: T2: community-map test cleans up only when it passes — Test only; resetPool also clears community maps.

- defer: T3: open streaks, matches and swaps deal places from a map that is now a draft — Worst case the game ends early with its standings; nothing competitive counts there.

- defer: T3: one dead panorama on a five-place map ends the match or streak early — The Phase 3 rule as written; the current round is still replaced.

- defer: T3: daily limits reset by purging, and a recheck counts against the maker again — At most one extra daily allowance, and only an owner's recheck adds to the count.

- fix-now: T3: profile best_score still counts community-map games — One join on official maps in the friends migration's profile_json; otherwise any maker shows 25,000.

- defer: T3: republishing rescales games and challenges already open on the map — Scores there feed no leaderboard; a fix needs the scale stored per game.

- obsolete: T3: intermittent unhandled import error in test output — Same RouteErrorPage test that Task 13 reports fixed.

- defer: T3: comment says a swapped-out place is never dealt — Untrue only for an official place past the ten-a-day limit, one chance in thousands.

- defer: T4: a party member only watching a running match cannot enqueue — They get match_running and can leave the party first.

- obsolete: T4: pair_ranked tries the rival's move lock instead of taking both in order — Deliberate and right: waiting would deadlock. The function's comment explains it.

- defer: T4 concern: rating_history has no clean-up — Two small rows a match; only this season and the last day are read, so a purge can come later.

- defer: T5: friend_answer treats a null p_accept as a decline — The site never sends null, and declining is the safe default.

- defer: T5: an invitation stays in the inbox after the two stop being friends — It ends after ten minutes, and anyone with the code may join anyway.

- defer: T5: 30 s invite limit also blocks a different member of the same party — Harmless: the friend has that party's invitation already.

- defer: T13: health bar names are truncated on wide screens too — Still true, but names have at most 20 characters and appear whole in the results.

- defer: T13: keyboard walk does not check controls that disappear when pressed — Test coverage only; expectFocusKept covers what follows the press.

- defer: T13: auto-scroll can push the round heading and mode note out of sight — Only for a player far down a long list on a small phone; one scroll shows them.

- defer: T14: 'no Google button' assertion can pass too early — Could hide a regression but cannot fail wrongly; unit tests cover the same rule.

- defer: T14 concern: places sharing one longitude over 2 km give zero-width bounds — Confirmed on the server, but it needs identical longitudes and breaks only the sample map.
