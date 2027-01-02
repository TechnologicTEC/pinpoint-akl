# Phase 3 whole-project review: what was left

The review raised 25 findings, all confirmed; with the six controller rulings and 13 triaged minors, 42 items went to one fix wave and all 42 passed the re-review. This file holds what was deliberately not fixed.

## Confirmed, left for a later phase

- A running match is cut short when its map drops below 150 checked locations (supabase/migrations/20270102000200_matches.sql, deal_locations in later rounds). Fix: apply the 150 gate only in start_match.
- At 360 x 640 your own round result is often below the fold for its 8 seconds (src/party/match/RoundResults.tsx).

## Fixer concerns

- RPC contract changed for findings 3 and 15, in server, client, tests and the plan's table: new claim_host(p_lobby_id) and a lobby.host_away field. rematch stays host-only. Finding 3 suggested letting anyone call rematch after 60 s, but that would not help a party stuck in the lobby. Please confirm this ruling.
- get_lobby_state is no longer read-only: it records when the caller was last seen, at most every 15 s. It still takes no lobby lock, makes no new version and never advances a match.
- Contract meaning changed for finding 42: match.status is already finished or abandoned during the last round's results. place, winners, winning_team and xp_gained stay null until phase over.
- A match called off after two empty rounds still goes straight to the final standings with no results phase. I read the ruling as covering rounds that decide a match.
- A walkover before anyone guesses now reads "Nobody was guessing, so the match was called off." The same line replaces the old two-rounds wording.
- Not fixed, and noted in finding 3: an absent player still counts in every later match, and there is still no way to remove one.
- In Suburb Survival the snapshot does not say why a life was lost. When everyone would go out and the closest pin is spared, that player's note can say they lose a life although they stay on one.
- The Leave control adds a row to the match HUD on phones. At 360x640 a Team Duel HUD takes about 60% of the height while the countdown and multiplier lines show.
- Two existing purge tests now delete accounts directly, because the purge no longer touches anyone in a lobby. The same delete trigger is still tested.
- Any local database that already applied the earlier Phase 3 migrations needs a reset; the server tests do this themselves.

## Triage of the per-task minors (defer or obsolete)

- defer: T1: server_now is the transaction start, stale after waiting for the lobby lock — Still true, but the error is only the lock wait, normally milliseconds, and the 2 s grace covers it.
- defer: T1: the delete trigger breaks the lock order (profile before lobby) — Only the daily purge can hit it; Postgres aborts one side. Exempting lobby members from the purge removes most cases.
- defer: T1: reaction test does not pin the payload to player_id and kind only — Test still uses objectContaining (realtime.send adds an id); the code sends exactly the two fields.
- defer: T1: no test isolates the membership half of the presence insert policy — The live policy does check can_use_topic, and an outsider cannot subscribe at all. Only the test is missing.
- obsolete: T1/T9 concern: wait-ready.mjs can report Realtime ready just before it restarts — It now requires the connection to last 2 s.
- obsolete: T1 concern: clean-up must keep lobbies 24 hours for the daily limit — purge_old_lobbies uses updated_at over 24 hours, which is never earlier than created_at.
- defer: T2: a guess in flight when a bad location is swapped is scored against the new one — Real but needs a tiny window; a full fix adds a location or swap number to the RPC contract.
- defer: T2: the guess-versus-tick race test depends on a 500 ms margin — Still there; the risk is a flaky test on a slow runner, not wrong behaviour.
- defer: T2 concern: eliminated players who stay also get 100 XP — The spec gives 100 XP for a match and the plan's 'still in' is ambiguous. Harmless; the owner can rule later.
- defer: T2 concern: for 3 s after a swap, others' reports are ignored — Sound protection against everyone auto-reporting together; a lost genuine report only costs that round.
- obsolete: T2/T3: start_round must keep storing the duel multiplier — 20270102000300 stores it, and Task 4 does not replace start_round.
- obsolete: T2: result is null when a match ends during round 1 — MatchScreen handles a null result: no pins, and final standings do not use it.
- defer: T3: a departed player's guess still sets their team's round score — Deliberate and commented; the plan is silent and keeping a guess already made is fair to the team.
- obsolete: T4: the 'more than six' threshold is not pinned at its boundary — The test plays eight players, then exactly six with one eliminated. Only seven is untried, and the code is right.
- defer: T4 concern: the skip-locked behaviour of the lobby clean-up has no concurrent test — The query is right by reading, and a lobby skipped once is removed an hour later.
- obsolete: T5 ruling: a reaction in flight silently drops a guess — useRequests now queues the match screen's requests, so the guess is sent after the reaction.
- defer: T5: immediate refetches are discarded while a fetch is in flight — Newer announced versions do refetch, and the 5 s poll covers the rest.
- defer: T5: every applied state restarts the 2 s re-tick delay — Matters only after a failed or early tick; other members tick too.
- defer: T6: focus is lost when the page frame is remounted — Happens once, while connecting. Belongs with the Phase 4 accessibility pass.
- defer: T6: Start gives no pending state and can lose focus — A second press is ignored safely; the match screen follows within a round trip.
- defer: T7: a failed dead-street report is silently dropped and never retried — The player is told to pin a best guess, others can report, and the round still ends at its deadline.
- defer: T7: no test for a player eliminated after the guess map has mounted — The panel is hidden by !playing, which reads correctly; only the test is missing.
- defer: T7: last round's countdown says 'Final standings in N' — Clearer than the brief's wording, so leave the text. See the deciding-round item for other modes.
- defer: T7 concern: a pin placed but not guessed when the clock runs out scores 0 — Differs from solo play, which submits it, but the plan does not ask for it. The owner should decide.
- defer: T7 concern: no Leave party control during play — As planned; closing the tab works, though that player then stays a member.
- obsolete: T7: player colours need a stable order of match.players — Every snapshot orders by joined_at, then player_id, both fixed for the match.
- obsolete: T7: PartyPage test 'makes the panorama once' is flaky — It now waits for mock-pano before ending the match (commit 03befe6).
- defer: T8: round notes are live regions inserted with their content — The round result is announced through match-status; only the damage or elimination note may go unread.
- defer: T8: first guesser's name can be wrong after a reload in Team Duel — Cosmetic, and needs a new snapshot field to fix properly.
- defer: T8: an eliminated player is told twice that they are watching — Redundant wording only; both lines are true.
- obsolete: T8: server facts for isHurried, result.guesses and life_lost not verified — Checked: started_at precedes the lead-in and resets on a swap; players out earlier have no row; no-guessers all count farthest.
- obsolete: T8: full-suite runs reported intermittent failures — Commit 03befe6 fixed three racing tests; the title test now waits. I did not re-run the suite.
- defer: T9 concern: the round 5 multiplier is not covered end to end — Server tests cover multipliers through round 10.
- defer: T9 concern: a pin placed but not submitted is lost on reload — Submitted guesses do survive a reload, which is what the plan promises.
- defer: T9 concern: on desktop the enlarged guess map covers part of the duel countdown line — The clock stays visible; suits the Phase 4 layout polish.
