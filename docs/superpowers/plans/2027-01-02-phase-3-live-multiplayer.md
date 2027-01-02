# Phase 3: Live Multiplayer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players gather in a party lobby with a join code and play live matches together in five modes (Live Classic, Duel, Team Duel, Last One Standing, Suburb Survival), with every score, health bar, life and elimination decided on the server.

**Architecture:** "Notify, then fetch." Every state-changing RPC bumps the lobby's version and broadcasts it with `realtime.send` on the private topic `lobby:<lobby id>`; clients answer a broadcast (and a 5-second fallback poll) by calling one snapshot RPC that returns only what that player may see. A match moves on through an idempotent `match_tick` that any member may call when a deadline passes. The match screen reuses the Phase 1 panorama and map seam with one panorama, one guess map and one result map.

**Tech Stack:** As Phase 2 (Supabase Postgres functions, PostGIS, `supabase-js`, Vitest, Playwright, the local Supabase CLI stack), plus Supabase Realtime broadcast and presence on private channels.

**Spec:** `docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md` ("Live multiplayer", "Platform rules"). Research: `docs/superpowers/research/2027-01-01-digest.md`, section `supabase-facts` (read CORRECTIONS and MISSED: `realtime.send`, private channels, presence policy, definer helper for the policy). A working private-channel check is in `docs/superpowers/research/test-stack-demo/private-channel.mjs`. The Phase 2 plan's "Global Constraints" still bind and are not repeated in full here.

## Global Constraints

- Original branding only. Mode names are ours: Live Classic, Duel, Team Duel, Last One Standing, Suburb Survival. No other game's name, art, layout or wording anywhere in the product.
- TypeScript `strict: true`. No `any` in exported signatures. Copy is NZ English. Every control is keyboard-operable with a visible focus ring and at least 44 px high; colours come from `src/ui/theme.css` tokens only.
- **Server layout, identity, errors and shapes are as in Phase 2:** tables and rule functions in schema `app`, row-level security on with no policies and no grants; rule functions `security definer set search_path = ''` with PostGIS written `extensions.…`; one `language sql security invoker` wrapper in `public` per API function; `revoke execute … from public, anon` then `grant execute … to authenticated` by full signature; the caller comes from `app.uid()`; failures go through `app.fail(code)`; results are `jsonb` in snake_case.
- **Applied migrations are never edited.** The five Phase 2 migrations are live on the hosted project. Phase 3 adds new migration files; to change an existing function, `create or replace` it in a new file with the same signature.
- **Realtime.** Broadcasts are sent only by `realtime.send(payload, event, topic, true)` from inside a definer function, on topic `lobby:<lobby uuid>`. The payload never carries game state: only `{version}` for event `changed`, and `{player_id, kind}` for event `reaction`. Clients cannot broadcast. Every function that broadcasts has a test that asserts on `realtime.messages`.
- **What a snapshot may show.** During the guessing phase: who has guessed, never where, and never the answer. The panorama is sent as `target: {pano_id}` only. After the round resolves: every pin, distance, score and the answer.
- **Clocks.** Every snapshot carries `server_now`; clients compute remaining time from the server's deadline and `server_now`, never from the device clock alone. A guess is accepted up to 2 s after the deadline.
- **Google.** The match screen creates one panorama object, one guess map and one result map for its life, on a screen reached by a person's click. Nothing Google returns is stored; panorama IDs are never logged.
- New error codes: `unknown_lobby`, `lobby_full`, `not_host`, `not_in_lobby`, `match_running`, `not_enough_players`, `too_many_players`, `bad_teams`, `unknown_match`, `not_in_match`, `already_guessed`, `round_over`.
- Tests never touch the hosted project. Only one agent uses the local stack at a time.
- Each task ends with `npm run lint && npm test && npm run build` passing (and `npm run test:server` for server tasks), then a commit.

## Review Focus

1. **A player closes the tab mid-match.** They stop guessing and score nothing each round; the others are never stuck: the round ends at its deadline, and a match in which nobody guesses for two rounds running is abandoned with no winner. Pinned in Task 2.
2. **A player reloads or loses the connection and comes back.** Opening `/party/<code>` again rejoins the same lobby and match at the current round with their guess, health and score intact, with the clock right. Pinned in Tasks 1, 5 and 9.
3. **Two things happen at once.** Two players guess in the same instant, two ticks arrive together, a guess lands as the deadline tick runs: the round resolves exactly once and no guess is lost or counted twice. Pinned in Task 2.
4. **The host leaves.** In the lobby or mid-match, the longest-present remaining player becomes host; an empty lobby closes. Pinned in Task 1.
5. **Somebody tries to see or change what they should not.** A non-member cannot read a lobby's snapshot or subscribe to its topic; a member cannot see pins or the answer before the round resolves, guess twice, guess for an eliminated player, or start a match without being host. Pinned in Tasks 1 and 2.
6. **A dead panorama in a live round.** Any player in the round can report it; the round restarts for everyone on a new location, at most twice a round. Pinned in Task 2.
7. **Wrong player counts and lopsided teams.** Starting a Duel with three players, a Team Duel with an empty team, or Last One Standing with two fails with a clear code, and the lobby says why the Start button is unavailable. Pinned in Tasks 2, 3, 4 and 6.
8. **Everyone is eliminated together.** In Suburb Survival, when a round would take the last life of every remaining player, the closest pin of that round survives and wins. In Last One Standing, players with no guess are eliminated before anyone who guessed. Pinned in Task 4.

## Mode rules (server)

Common: a lobby has 1 to 10 players, a mode, an online official map, a movement setting and a round time limit of 10 to 600 s (never "off"). A round's deadline is its start plus 3 s lead-in plus the limit. The results phase lasts 8 s. A round resolves when every player still in (not eliminated, not left) has guessed, or at the deadline plus the 2 s grace, whichever is first. No guess scores 0. A player who leaves the lobby during a match is out of that match: they no longer count for "everyone has guessed", and the mode treats them as below. A match with fewer than two players still in ends at once; the remaining player (or team) wins. The deciding round has its results phase like any other, and the final standings follow it; the winner and the XP are settled as the round resolves, so leaving meanwhile changes nothing. A match whose last two resolved rounds both had no guess at all is `abandoned` at once: no winner, no XP. So is a match that ends, in whatever way, without a guess from anyone in any round. Finishing a match awards each player who did not leave 100 XP, plus 100 to each winner, and `first_win` to a first-time winner.

| Mode | Players | Default limit | Rules |
|---|---|---|---|
| `classic` Live Classic | 2 to 10 | 90 s | `rounds` rounds (1 to 10, default 5). Highest total wins; a tie goes to the smaller total distance (no guess counts as the map's scale); still tied, all tied players win. |
| `duel` Duel | exactly 2 | 60 s | 6,000 health each. The first guess of a round brings the deadline forward to 15 s from that moment if that is sooner. The lower scorer of the round loses `round(gap × multiplier)` health; equal scores, no damage. Multiplier: 1 for rounds 1 to 4, 1.5 for round 5, then +0.5 each round. Health stops at 0; the player at 0 loses. After 30 rounds the higher health wins (equal: both win). A player who leaves loses. |
| `team_duel` Team Duel | 2 to 6, teams 1 and 2, each with at least one player | 60 s | As Duel with 6,000 health a team. A team's round score is its best member's. The countdown after the first guess is 20 s. A team with nobody left in loses. |
| `last_standing` Last One Standing | 3 to 10 | 60 s | Each round the lowest scorer still in is eliminated; two are eliminated while more than six remain. No guess ranks below any guess; among guesses, equal scores go against the later guess; among players with no guess, the lower running total goes first, then the later joiner. The last player in wins. A player who leaves is eliminated at once. |
| `survival` Suburb Survival | 3 to 10 | 60 s | Three lives each. Locations all have a suburb. A pin is right when `app.suburb_at(pin)` is the location's suburb. A wrong pin or no guess costs a life. From round 6 the farthest pin among players still in also costs a life (no guess counts as farthest; it still costs only one life more, so at most two a round). A player at 0 lives is eliminated. If a round would eliminate everyone still in, the one with the closest pin survives with one life. The last player in wins. |

## RPC contract

All in `public`, granted to `authenticated` only.

```text
lobby        {id, code, host_id, mode, map, settings:{movement,time_limit_s,rounds}, status, version,
              host_away: boolean}
             status: open | in_match | closed
member       {player_id, nickname, level, team, ready, is_host, is_me, joined_at}
match_player {player_id, nickname, team, in_match, left, has_guessed, total_score, health, lives,
              eliminated_round, place}
match        {match_id, mode, map, settings, status, phase, round_no, total_rounds, multiplier,
              target:{pano_id}|null, heading, started_at, deadline, phase_ends_at,
              players:[match_player], teams:[{team, health}]|null,
              my_guess:{lat,lng}|null, i_am_in: boolean,
              result: round_result|null, winners:[player_id]|null, winning_team: int|null, xp_gained: int|null}
             status: active | finished | abandoned        phase: guessing | results | over
round_result {round_no, actual:{lat,lng}, actual_suburb:{id,name,paths}|null,
              guesses:[{player_id, guess:{lat,lng}|null, distance_m, score, correct, life_lost, lives_lost,
                        eliminated, damage}],
              damage:{to_player, to_team, amount}|null}
state        {lobby, members:[member], match: match|null, server_now}
```

`total_rounds` is the round count for `classic` and null for the others. `health` is set for `duel` (per player) and null otherwise; `teams` is set for `team_duel`; `lives` for `survival`. `target`, `heading`, `started_at`, `deadline` are set in phase `guessing`; `result` in phases `results` and `over` (the last round's). `correct`, `life_lost` and `lives_lost` are null outside `survival`; `lives_lost` is how many lives the player really lost in the round (lives before less lives after, so never more than they had, and 0 for a spared player on their last life), and `life_lost` is true exactly when it is above 0; `damage` inside a guess is null outside the duel modes. `xp_gained` is the caller's. It, `place`, `winners` and `winning_team` are set in phase `over`. `place` is 1 for winners and otherwise the finishing order. `status` is `finished` or `abandoned` from the moment the match is settled, which is already so in the results phase of its last round: that is how a client knows that the final standings come next. `host_away` is true once the server has heard nothing from the host for 90 s; asking for the state counts as being heard from.

| Function | Returns | Notes |
|---|---|---|
| `create_lobby(p_mode text, p_map_slug text, p_settings jsonb)` | `state` | The caller becomes host and leaves any other lobby. The code is 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. `rate_limited` after 20 lobbies in 24 hours. |
| `join_lobby(p_code text)` | `state` | Case-insensitive. Already a member: returns the state (this is how a reload reconnects). Otherwise leaves any other lobby and joins. `unknown_lobby` for an unknown or closed code, `lobby_full` at 10. Joining while a match runs is allowed; the newcomer waits for the next match (`i_am_in: false`). |
| `leave_lobby(p_lobby_id uuid)` | `true` | Host passes to the longest-present member; the last member out closes the lobby. |
| `update_lobby(p_lobby_id uuid, p_mode text, p_map_slug text, p_settings jsonb)` | `state` | Host only (`not_host`), lobby `open` only (`match_running`). Changing mode to or from `team_duel` resets teams (alternating by join order for `team_duel`, null otherwise). |
| `set_ready(p_lobby_id uuid, p_ready boolean)` | `state` | Advisory: the host may start whatever the ready flags say. |
| `set_team(p_lobby_id uuid, p_team int)` | `state` | 1 or 2, `team_duel` lobbies only (`bad_teams` otherwise), lobby `open` only. |
| `start_match(p_lobby_id uuid)` | `state` | Host only. `not_enough_players`, `too_many_players`, `bad_teams`, `no_locations`, `match_running`. |
| `claim_host(p_lobby_id uuid)` | `state` | Any member, in any status: the caller becomes host in place of one who is away (`host_away`), or `not_host` while the host is there. For the host it only returns the state. |
| `get_lobby_state(p_lobby_id uuid)` | `state` | Members only (`not_in_lobby`). It notes that the caller is there, and never changes the lobby or advances a match. |
| `match_guess(p_match_id uuid, p_round_no int, p_lat float8, p_lng float8)` | `state` | `not_in_match` (not a player, eliminated or left), `round_over` (wrong round, wrong phase, or past the grace), `already_guessed`, `invalid_guess`. Resolves the round when it was the last guess awaited. |
| `match_tick(p_match_id uuid)` | `state` | Any lobby member. Does whatever is due and nothing otherwise: resolve a round whose deadline (plus grace) has passed; after the results phase start the next round or finish the match. |
| `match_report_bad(p_match_id uuid, p_round_no int)` | `state` | A player still in, guessing phase. Replaces the location for everyone, discards the round's guesses, restarts its clock. At most 2 a round, and 3 a match for each player (`rate_limited` after). The location goes stale only under the Phase 2 limit (ten a player in 24 hours). |
| `rematch(p_lobby_id uuid)` | `state` | Host only, when the lobby's match is in phase `over`: the lobby goes back to `open`, ready flags cleared. |
| `send_reaction(p_lobby_id uuid, p_kind text)` | `true` | Kinds `wave`, `gg`, `wow`, `ha`, `hmm`, `ouch`. One every 2 s a player (`rate_limited`). Broadcasts event `reaction`; does not bump the version. |

## File Map

| Path | Responsibility | Task |
|---|---|---|
| `supabase/migrations/20270102000100_lobbies.sql`, `server-tests/lobbies.test.ts`, `server-tests/realtime.test.ts`, `server-tests/party.ts` | Lobby tables and RPCs, broadcast, Realtime policies, reactions | 1 |
| `supabase/migrations/20270102000200_matches.sql`, `server-tests/matches.test.ts` | Match engine and Live Classic | 2 |
| `supabase/migrations/20270102000300_duels.sql`, `server-tests/duels.test.ts` | Duel and Team Duel | 3 |
| `supabase/migrations/20270102000400_elimination.sql`, `server-tests/elimination.test.ts` | Last One Standing, Suburb Survival, lobby clean-up | 4 |
| `src/lib/partyTypes.ts`, `src/online/partyApi.ts`, `src/online/realtime.ts`, `src/online/client.ts`, `src/api/index.ts`, `src/party/useLobby.ts`, `src/party/clock.ts`, `src/test/helpers.ts`, `src/lib/types.ts` | Party client plumbing | 5 |
| `src/features/party/*`, `src/app/routes.tsx`, `src/app/AppLayout.tsx` | Create or join page, lobby view | 6 |
| `src/party/MatchScreen.tsx`, `src/party/match/*` | Match screen, Live Classic, reactions | 7 |
| `src/party/modes/*` | Duel, Team Duel, Last One Standing, Suburb Survival panels | 8 |
| `e2e-server/party.spec.ts`, `e2e-server/duel.spec.ts`, `README.md` | End-to-end tests, owner guide | 9 |

## Execution Order

- **Round 1** (parallel worktrees): track `s` (Tasks 1, 2, 3, 4), track `c` (Tasks 5, 6, 7, 8). Track `c` builds against the contract above with fakes.
- **Round 2:** Task 9.
- Then one whole-branch review, one fix wave, and the release: apply the four new migrations to the hosted project (`dxankznwlqezzfgdrrot`), run the advisors, push.

---

### Task 1: Lobbies, broadcast and Realtime policies

**Files:**
- Create: `supabase/migrations/20270102000100_lobbies.sql`, `server-tests/lobbies.test.ts`, `server-tests/realtime.test.ts`, `server-tests/party.ts`
- Modify: `server-tests/fixtures.ts` (`resetPool` also clears the new tables), `server-tests/helpers.ts` only if a helper below cannot live in `party.ts`

**Interfaces:**
- Consumes (Phase 2): `app.uid()`, `app.fail(text)`, `app.valid_settings(jsonb)`, `app.map_json(app.maps)`, `app.level_for(int)`, tables `app.profiles`, `app.maps`; test helpers `newUser`, `rpc`, `rpcError`, `admin`, and fixtures `makeAdmin`, `seedPool`.
- Produces tables: `app.lobbies(id uuid pk default gen_random_uuid(), code text unique, host_id uuid, mode text, map_id int, movement text, time_limit_s int, rounds int, status text, version bigint default 1, match_id uuid, created_at timestamptz, updated_at timestamptz)`; `app.lobby_players(lobby_id uuid references app.lobbies on delete cascade, player_id uuid references app.profiles on delete cascade, team int, ready boolean default false, joined_at timestamptz, last_reaction_at timestamptz, primary key (lobby_id, player_id))` with a unique index on `player_id` (one lobby a player).
- Produces SQL for Tasks 2 to 4: `app.member_lobby(p_lobby_id uuid) returns app.lobbies` (locks the lobby row `for update`; `not_in_lobby` unless the caller is a member); `app.touch_lobby(p_lobby_id uuid) returns void` (adds 1 to `version`, sets `updated_at`, and broadcasts `{version}` as event `changed` on `lobby:<id>`); `app.state_json(p_lobby_id uuid) returns jsonb` (the `state` shape for the caller; `match` is null until Task 2 replaces this function); `app.mode_limits(p_mode text) returns table (min_players int, max_players int, default_limit_s int)`; `app.remove_member(p_lobby_id uuid, p_player uuid) returns void` (deletes the membership, passes the host on or closes the lobby; Task 2 replaces it to also take the player out of a running match).
- Produces `app.can_use_topic(p_topic text) returns boolean` (definer, stable: true when the topic is `lobby:<uuid>` and the caller is a member of that lobby) and two policies on `realtime.messages` for `authenticated`: select using `app.can_use_topic(realtime.topic())`, and insert with check `extension = 'presence' and app.can_use_topic(realtime.topic())`.
- Produces `server-tests/party.ts`: `makeLobby(host: string, opts?: { mode?: string; map?: string; settings?: Settings }): Promise<State>`; `joinAll(code: string, players: string[]): Promise<void>`; `broadcasts(lobbyId: string): Promise<{ event: string; payload: Record<string, unknown> }[]>` (rows of `realtime.messages` for the topic, oldest first); `clearBroadcasts(lobbyId: string): Promise<void>`.

- [ ] **Step 1: Write the failing tests in `server-tests/lobbies.test.ts`:**

```ts
test('create_lobby makes the caller host of an open lobby with a 6-character code', async () => {
  const s = await rpc<State>(a, 'create_lobby', { p_mode: 'classic', p_map_slug: 'central', p_settings: S90 });
  expect(s.lobby).toMatchObject({ host_id: a, mode: 'classic', status: 'open', version: 1, settings: S90 });
  expect(s.lobby.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  expect(s.members).toEqual([expect.objectContaining({ player_id: a, is_host: true, is_me: true, ready: false, team: null })]);
  expect(s.match).toBeNull();
  expect(Date.parse(s.server_now)).not.toBeNaN();
});
test.each([
  [{ p_mode: 'chess' }, 'invalid_settings'], [{ p_map_slug: 'nowhere' }, 'unknown_map'],
  [{ p_settings: { movement: 'move', time_limit_s: null, rounds: 5 } }, 'invalid_settings'],   // a live round always has a limit
  [{ p_settings: { movement: 'move', time_limit_s: 9, rounds: 5 } }, 'invalid_settings'],
])('create_lobby refuses %j', …);
test('create_lobby refuses a map that is not online', …);                      // no_locations
test('join_lobby is case-insensitive, lists members in join order and bumps the version', …);
test('join_lobby again returns the same state without a second membership or a version bump', …);
test('join_lobby refuses an unknown code, a closed lobby and an eleventh player', …);   // unknown_lobby, unknown_lobby, lobby_full
test('joining or creating a second lobby leaves the first', …);
test('when the host leaves, the longest-present member becomes host; the last one out closes the lobby', …);
test('update_lobby is host-only and changes mode, map and settings', …);       // not_host for others
test('changing to team_duel deals teams 1,2,1,2 by join order; changing away clears them', …);
test('set_team works only in a team_duel lobby and only for 1 or 2', …);       // bad_teams
test('set_ready flips only the caller’s flag', …);
test('get_lobby_state refuses a non-member', …);                               // not_in_lobby
test('every lobby function refuses anon, and no lobby table is readable', …);
test('a profile deleted by the purge leaves its lobby cleanly (host passes on)', …);
test('the 21st lobby in a day fails with rate_limited', …);
```

and in `server-tests/realtime.test.ts`:

```ts
test('each state-changing call broadcasts {version} once on lobby:<id>, privately', async () => {
  // create, join, set_ready, update_lobby, leave: after each, broadcasts(lobbyId) has one more row
  // {event:'changed', payload: expect.objectContaining({version: n})} and the row is private
});
test('a call that fails broadcasts nothing', …);                                // not_host update: row count unchanged
test('send_reaction broadcasts {player_id, kind} as event reaction without bumping the version', …);
test('send_reaction refuses an unknown kind, a non-member, and a second reaction within 2 s', …);  // invalid_settings, not_in_lobby, rate_limited
test('a member receives the broadcast over a private channel; a non-member cannot subscribe', async () => {
  // two supabase-js clients signed in anonymously against API_URL; the member joins the lobby by RPC,
  // subscribes to `lobby:<id>` with { config: { private: true } } and receives `changed` after set_ready;
  // the outsider's subscribe ends in CHANNEL_ERROR
});
test('a member cannot broadcast on the topic from the client', …);              // send() is refused or never delivered
test('a member can track presence on the topic', …);
```

- [ ] **Step 2: Run `npm run test:server -- lobbies realtime`.** Expected: FAIL, `function public.create_lobby does not exist`.
- [ ] **Step 3: Write `20270102000100_lobbies.sql`.** `realtime.send` fails silently when it is not allowed, so call it only from definer functions and rely on the tests above. The policies on `realtime.messages` are created with `create policy` inside a `do` block that drops a policy of the same name first.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS, including every Phase 2 test.
- [ ] **Step 5: Commit** (`add party lobbies with private broadcasts`).

### Task 2: Match engine and Live Classic

**Files:**
- Create: `supabase/migrations/20270102000200_matches.sql`, `server-tests/matches.test.ts`
- Modify: `server-tests/party.ts`, `server-tests/fixtures.ts` (`resetPool`)

**Interfaces:**
- Consumes: Task 1; Phase 2's `app.deal_locations(p_map_id int, p_count int, p_exclude bigint[], p_need_suburb boolean default false) returns bigint[]`, `app.haversine_m`, `app.score_for`, `app.valid_pin(lat, lng)`, `app.suburb_at(lat, lng)`, `app.suburb_paths(…)`, `app.award_badge(uuid, text)`, `app.refresh_map_counts()`.
- Produces tables: `app.matches(id uuid pk, lobby_id uuid references app.lobbies on delete cascade, mode text, map_id int, movement text, time_limit_s int, rounds int, status text, phase text, round_no int, phase_ends_at timestamptz, empty_rounds int default 0, winning_team int, started_at, finished_at)`; `app.match_players(match_id uuid references app.matches on delete cascade, player_id uuid references app.profiles on delete cascade, team int, total_score int default 0, total_distance_m float8 default 0, health int, lives int, eliminated_round int, left_at timestamptz, place int, xp_awarded int, joined_at timestamptz, primary key (match_id, player_id))`; `app.match_rounds(match_id uuid, round_no int, location_id bigint, heading int, started_at timestamptz, deadline timestamptz, first_guess_at timestamptz, swaps int default 0, multiplier numeric default 1, resolved_at timestamptz, damage jsonb, primary key (match_id, round_no))`; `app.match_guesses(match_id uuid, round_no int, player_id uuid, lat float8, lng float8, distance_m float8, score int, suburb_id text, correct boolean, lives_lost int, eliminated boolean default false, damage int, guessed_at timestamptz, primary key (match_id, round_no, player_id))`.
- Produces the mode seam Tasks 3 and 4 fill in, each called inside the match's lock:
  - `app.mode_setup(m app.matches) returns void`: sets starting health or lives on `match_players`. This task: nothing for `classic`.
  - `app.mode_on_guess(m app.matches, p_round_no int) returns void`: called after each accepted guess. This task: nothing.
  - `app.mode_resolve(m app.matches, p_round_no int) returns void`: called once when a round resolves, after every guess row (including a null-pin row for each player still in who did not guess) has its distance and score; it sets damage, lives, eliminations. This task: nothing for `classic`.
  - `app.mode_is_over(m app.matches) returns boolean`: after `mode_resolve`. This task: for `classic`, `round_no = rounds`.
  - `app.mode_rank(m app.matches) returns void`: sets `place` on every player and `winning_team` when the match ends. This task: `classic` ranking.
  - Each is one `case m.mode` with a branch per mode; later tasks replace the function adding their branches and keep the earlier ones.
- Produces `app.still_in(m app.matches) returns setof uuid` (players not eliminated and not left), `app.end_match(m app.matches, p_status text) returns void` (ranks, awards XP and `first_win`, sets status, phase `over`), and replaces `app.state_json` and `app.remove_member`.
- Adds to `server-tests/party.ts`: `startMatch(host, lobbyId): Promise<State>`; `answerOf(state: State): { lat: number; lng: number }` (parses the fixture's `mock-<lat>,<lng>` id); `offset(p, metresNorth): { lat, lng }`; `guess(uid, state, pin | null): Promise<State>`; `expire(matchId): Promise<void>` (as `postgres`, moves the current phase's end into the past: the round's `deadline` by more than the grace, or `phase_ends_at`); `tick(uid, matchId): Promise<State>`; `playRound(state, pins: Record<string, Pin | null>): Promise<State>` (everyone in `pins` guesses, null entries do not; then `expire` and `tick` if the round is still open; returns the results-phase state); `nextRound(uid, matchId)` (`expire` the results phase, `tick`).

- [ ] **Step 1: Write the failing tests in `server-tests/matches.test.ts`:**

```ts
test('start_match is host-only, needs 2 players for classic, and puts the lobby in_match', …);   // not_host, not_enough_players
test('a started match shows round 1 in the guessing phase with a panorama id and no position', async () => {
  const m = s.match!;
  expect(m).toMatchObject({ mode: 'classic', status: 'active', phase: 'guessing', round_no: 1, total_rounds: 5, result: null, my_guess: null, i_am_in: true });
  expect(Object.keys(m.target!)).toEqual(['pano_id']);
  expect(Date.parse(m.deadline!) - Date.parse(m.started_at!)).toBe((3 + 90) * 1000);
  expect(JSON.stringify(s)).not.toContain(String(answerOf(s).lat).slice(0, 8) + '"');   // no coordinate outside the fixture id
});
test('while guessing, others see that a player has guessed but not where; the guesser sees my_guess', …);
test('the round resolves when the last awaited guess arrives, with every pin, distance, score and the answer', async () => {
  // a guesses the answer, b 1 km north: result.guesses has both; a.score 5000; b.score === scoreForDistance(haversineM(...), map.scaleM)
  // phase 'results', phase_ends_at 8 s after resolution; players' total_score updated; has_guessed reset next round
});
test('a round with a missing guess resolves only on a tick after the deadline plus 2 s; the absent player scores 0', …);
test('match_tick before anything is due changes nothing and broadcasts nothing', …);
test('after the results phase a tick starts the next round on a new location; a second tick does nothing', …);
test('two ticks at once start one round; two guesses at once from one player record one', …);   // Promise.allSettled
test('a guess in the same instant as the resolving tick is either counted or refused with round_over, never lost silently', …);
test.each([
  ['a second guess', 'already_guessed'], ['a guess for the previous round', 'round_over'],
  ['a guess 3 s after the deadline', 'round_over'], ['a guess during results', 'round_over'],
  ['a pin far outside Auckland', 'invalid_guess'], ['a guess from a lobby member who joined after the start', 'not_in_match'],
  ['a guess from a stranger', 'not_in_lobby'],
])('%s fails with %s', …);
test('a guess 1 s after the deadline still counts', …);
test('five rounds finish the match: highest total wins, places are set, everyone gets 100 XP and the winner 200 and first_win', …);
test('a tie on total goes to the smaller total distance; a full tie makes both winners', …);
test('a player who leaves mid-match is out: the round no longer waits for them and they get no XP', …);
test('when one of two players leaves, the other wins at once', …);
test('two rounds running with no guess at all abandon the match: no winner, no XP', …);
test('match_report_bad restarts the round for everyone on a new location and discards its guesses, twice at most', …);  // third: rate_limited
test('rematch is host-only and only when the match is over; it reopens the lobby and clears ready', …);   // not_host, match_running
test('a newcomer who joins mid-match sees the match with i_am_in false and is in the next one', …);
test('update_lobby, set_team and start_match fail with match_running during a match', …);
test('every change broadcasts one version: a guess, a resolution, a tick that starts a round, the end', …);
test('get_lobby_state never advances a match', …);          // deadline long past: state still guessing until a tick
```

- [ ] **Step 2: Run `npm run test:server -- matches`.** Expected: FAIL.
- [ ] **Step 3: Write `20270102000200_matches.sql`.** Every function that changes a match first locks the lobby row through `app.member_lobby` (one lock order: lobby, then match). Rounds are dealt one at a time with `app.deal_locations`, excluding locations already used in the match, needing a suburb when the mode is `survival`. `match_guess` inserts the guess with its distance and score, calls `app.mode_on_guess`, and resolves the round when no player still in is awaited. Resolution inserts the null-pin rows, adds scores and distances to the totals (a null pin adds the map's scale to the distance total), calls `app.mode_resolve`, then ends the match or opens the 8 s results phase.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the live match engine and Live Classic`).

### Task 3: Duel and Team Duel

**Files:**
- Create: `supabase/migrations/20270102000300_duels.sql`, `server-tests/duels.test.ts`

**Interfaces:**
- Consumes: Task 2's mode seam and test helpers. Replaces `app.mode_setup`, `app.mode_on_guess`, `app.mode_resolve`, `app.mode_is_over`, `app.mode_rank` (same signatures, `classic` branches kept).
- Produces `app.duel_multiplier(p_round_no int) returns numeric`.

- [ ] **Step 1: Write the failing tests in `server-tests/duels.test.ts`:**

```ts
test.each([[1, 1], [4, 1], [5, 1.5], [6, 2], [7, 2.5], [10, 4]])('round %i has multiplier %f', …);
test('a duel needs exactly two players', …);                      // not_enough_players with 1, too_many_players with 3
test('both start on 6000 health and the state carries the round’s multiplier', …);
test('the lower scorer loses the gap: 5000 against 3200 leaves 6000 and 4200', async () => {
  // b's pin is placed so that b scores exactly what scoreForDistance gives; damage = 5000 − b.score
  // result.damage = {to_player: b, to_team: null, amount}; each guess row carries its damage (0 for the winner)
});
test('equal scores, and a round nobody guesses, do no damage', …);
test('no guess against a guess takes the full score as damage', …);
test('the first guess brings the deadline to 15 s from then when that is sooner, and not when it is later', async () => {
  // limit 60: after a's guess, deadline ≈ first_guess_at + 15 s; with limit 10 the deadline does not move
});
test('from round 5 damage is multiplied: a gap of 1000 in round 5 costs 1500', …);   // postgres sets round_no for the set-up
test('health stops at 0 and that ends the match: the other player wins with 200 XP and first_win', …);
test('a player who leaves a duel loses at once', …);
test('round 30 ends an undecided duel: higher health wins, equal health makes both winners', …);
test('team duel: teams are required, each with a player', …);   // bad_teams when one team is empty
test('team duel: a team scores its best member’s round, the countdown is 20 s, and health is shared', async () => {
  // 2 v 1: team 1 scores max(5000, 1000); team 2 scores 3000 → team 2 loses 2000; teams: [{team:1,health:6000},{team:2,health:4000}]
});
test('team duel: the team at 0 loses; every member of the winning team wins', …);
test('team duel: a team whose last member leaves loses', …);
```

- [ ] **Step 2: Run `npm run test:server -- duels`.** Expected: FAIL.
- [ ] **Step 3: Write `20270102000300_duels.sql`.** Team health lives on `app.match_players.health` of every member (kept equal) so one code path serves both modes; `teams` in the snapshot is derived.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add Duel and Team Duel`).

### Task 4: Last One Standing, Suburb Survival and lobby clean-up

**Files:**
- Create: `supabase/migrations/20270102000400_elimination.sql`, `server-tests/elimination.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3 (replaces the five mode functions again, keeping every earlier branch), `loadSuburbs` from `server-tests/fixtures.ts`.
- Produces `app.purge_old_lobbies() returns int`: closes and deletes lobbies (with their matches) not updated for 24 hours; scheduled hourly with pg_cron in the same guarded `do` block style as the Phase 2 purge.

- [ ] **Step 1: Write the failing tests in `server-tests/elimination.test.ts`:**

```ts
// Last One Standing
test('needs 3 to 10 players', …);
test('the lowest scorer is eliminated each round and the last player in wins', async () => {
  // 4 players; round 1: d farthest → eliminated (guess row eliminated: true, eliminated_round 1)
  // round 2: c; round 3: b → a wins; places 1..4 in reverse elimination order
});
test('an eliminated player cannot guess and is not awaited', …);               // not_in_match
test('no guess ranks below any guess', …);
test('equal scores go against the later guess', …);
test('with no guess from two players, the lower running total goes first', …);
test('two are eliminated a round while more than six remain', …);              // 8 players: 8 → 6 → 5
test('a player who leaves is eliminated at once and the round goes on', …);
// Suburb Survival
test('everyone starts on three lives and rounds only use locations with a suburb', …);
test('a pin in the right suburb keeps its lives, even 1 km from the answer; a wrong suburb or no guess costs one', …);
test('the result names the actual suburb with its outline, and marks each guess correct or not', …);
test('a player at 0 lives is eliminated; the last player in wins', …);
test('from round 6 the farthest pin among those still in also loses a life, so a wrong farthest pin loses two', …);
test('before round 6 the farthest pin costs nothing', …);
test('when a round would eliminate everyone left, the closest pin survives on one life and wins', …);
// Clean-up
test('purge_old_lobbies removes lobbies idle for a day with their matches and keeps active ones', …);
test('the clean-up runs hourly', …);                                            // cron.job row
```

- [ ] **Step 2: Run `npm run test:server -- elimination`.** Expected: FAIL.
- [ ] **Step 3: Write `20270102000400_elimination.sql`.**
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add Last One Standing, Suburb Survival and lobby clean-up`).

### Task 5: Party client plumbing

**Files:**
- Create: `src/lib/partyTypes.ts`, `src/online/partyApi.ts`, `src/online/realtime.ts`, `src/party/useLobby.ts`, `src/party/clock.ts`, tests beside each
- Modify: `src/online/client.ts` (export what `realtime.ts` needs to reach the one Supabase client; it stays the only importer of `@supabase/supabase-js`), `src/api/index.ts` (exports `party`), `src/lib/types.ts` (the new error codes), `src/test/helpers.ts` (`fakeParty`)

**Interfaces (produces):**

```ts
// src/lib/partyTypes.ts: camelCase mirrors of the contract
export type PartyMode = 'classic' | 'duel' | 'team_duel' | 'last_standing' | 'survival';
export type ReactionKind = 'wave' | 'gg' | 'wow' | 'ha' | 'hmm' | 'ouch';
export type LobbyInfo = { id: string; code: string; hostId: string; mode: PartyMode; map: MapInfo;
  settings: GameSettings; status: 'open' | 'in_match' | 'closed'; version: number };
export type Member = { playerId: string; nickname: string; level: number; team: 1 | 2 | null; ready: boolean;
  isHost: boolean; isMe: boolean; joinedAt: string };
export type MatchPlayer = { playerId: string; nickname: string; team: 1 | 2 | null; inMatch: boolean; left: boolean;
  hasGuessed: boolean; totalScore: number; health: number | null; lives: number | null;
  eliminatedRound: number | null; place: number | null };
export type RoundGuess = { playerId: string; guess: LatLng | null; distanceM: number | null; score: number;
  correct: boolean | null; lifeLost: boolean | null; livesLost: number | null;
  eliminated: boolean; damage: number | null };
export type RoundResult = { roundNo: number; actual: LatLng;
  actualSuburb: { id: string; name: string; paths: LatLng[][] } | null; guesses: RoundGuess[];
  damage: { toPlayer: string | null; toTeam: 1 | 2 | null; amount: number } | null };
export type MatchState = { matchId: string; mode: PartyMode; map: MapInfo; settings: GameSettings;
  status: 'active' | 'finished' | 'abandoned'; phase: 'guessing' | 'results' | 'over'; roundNo: number;
  totalRounds: number | null; multiplier: number; target: { panoId: string } | null; heading: number | null;
  startedAt: string | null; deadline: string | null; phaseEndsAt: string | null; players: MatchPlayer[];
  teams: { team: 1 | 2; health: number }[] | null; myGuess: LatLng | null; iAmIn: boolean;
  result: RoundResult | null; winners: string[] | null; winningTeam: 1 | 2 | null; xpGained: number | null };
export type PartyState = { lobby: LobbyInfo; members: Member[]; match: MatchState | null; serverNow: string };
export const MODE_LIMITS: Record<PartyMode, { min: number; max: number; defaultLimitS: number }>;
//   classic 2-10 / 90, duel 2-2 / 60, team_duel 2-6 / 60, last_standing 3-10 / 60, survival 3-10 / 60

export interface PartyApi {
  createLobby(mode: PartyMode, mapSlug: string, settings: GameSettings): Promise<PartyState>;
  joinLobby(code: string): Promise<PartyState>;
  leaveLobby(lobbyId: string): Promise<void>;
  updateLobby(lobbyId: string, mode: PartyMode, mapSlug: string, settings: GameSettings): Promise<PartyState>;
  setReady(lobbyId: string, ready: boolean): Promise<PartyState>;
  setTeam(lobbyId: string, team: 1 | 2): Promise<PartyState>;
  startMatch(lobbyId: string): Promise<PartyState>;
  getState(lobbyId: string): Promise<PartyState>;
  guess(matchId: string, roundNo: number, pin: LatLng): Promise<PartyState>;
  tick(matchId: string): Promise<PartyState>;
  reportBad(matchId: string, roundNo: number): Promise<PartyState>;
  rematch(lobbyId: string): Promise<PartyState>;
  react(lobbyId: string, kind: ReactionKind): Promise<void>;
  /** Listens on the lobby's private topic. Returns a function that stops listening. */
  subscribe(lobbyId: string, handlers: { onChanged(version: number): void;
    onReaction(playerId: string, kind: ReactionKind): void; onPresence(onlineIds: string[]): void;
    onStatus?(connected: boolean): void }): () => void;
}

// src/online/partyApi.ts
export function createPartyApi(client: RpcClient, channels: LobbyChannels): PartyApi;
// src/online/realtime.ts
export type LobbyChannels = { open(lobbyId: string, playerId: () => Promise<string>, handlers: …): () => void };
export function createLobbyChannels(getSupabase: () => Promise<SupabaseLike>): LobbyChannels;
// src/api/index.ts
export const party: PartyApi | null;                  // null when no server is configured

// src/party/clock.ts
/** Milliseconds from the device's clock to the server's, from a snapshot taken at `receivedAt` (device ms). */
export function clockOffset(serverNow: string, receivedAt: number): number;
/** Whole seconds left until `deadline` (ISO), never negative. */
export function secondsLeft(deadline: string, offsetMs: number, now: number): number;

// src/party/useLobby.ts
export type LobbyView =
  | { status: 'joining' }
  | { status: 'ready'; state: PartyState; offsetMs: number; onlineIds: string[]; connected: boolean;
      reactions: { id: number; playerId: string; kind: ReactionKind }[] }
  | { status: 'failed'; code: GameErrorCode | 'unexpected' };
export function useLobby(code: string): { view: LobbyView; actions: {
  setReady(ready: boolean): void; setTeam(team: 1 | 2): void;
  update(mode: PartyMode, mapSlug: string, settings: GameSettings): void; start(): void;
  guess(pin: LatLng): void; reportBad(): void; rematch(): void; react(kind: ReactionKind): void;
  leave(): Promise<void> }; busy: boolean; actionError: GameErrorCode | null };

// src/test/helpers.ts
export function fakeParty(overrides?: Partial<PartyApi>): PartyApi;   // rejects unless supplied; subscribe returns a no-op
```

Behaviour of `useLobby` (tested with `fakeParty` and fake timers; the api comes from a `PartyProvider`/`useParty()` pair in `src/party/useLobby.ts`'s neighbour `src/party/context.tsx`):
- On mount it calls `joinLobby(code)`; a `GameError` gives `failed` with its code. On success it subscribes to the lobby's topic.
- A `changed` broadcast with a version above the one held fetches `getState`; several arriving together cause one fetch, then one more if a newer version arrived meanwhile. A state with a lower version than the one held is dropped.
- It also fetches every 5 s, and immediately when the tab becomes visible again or the channel reconnects.
- **Ticks.** While a match is active it sets one timer for the moment the current phase ends by the server's clock (`deadline` plus 2.2 s in `guessing`, `phaseEndsAt` plus 0.2 s in `results`), calls `tick(matchId)` then, and applies the answer. A `round_over`/`unknown_match` from a tick is ignored. The timer is reset whenever the phase, round or deadline changes (the deadline moves in the duel modes).
- Every action applies the state its RPC returns, sets `busy` while in flight (a second press is ignored) and puts a `GameError` code in `actionError` until the next action. `already_guessed` and `round_over` from `guess` are not errors: it fetches the state instead.
- Reactions received are kept for 3 s each. `leave()` unsubscribes, calls `leaveLobby` and resolves even if the call fails. Unmounting unsubscribes and clears every timer but does not leave the lobby (a reload must be able to come back).
- `createLobbyChannels`: one channel `lobby:<id>` with `{ config: { private: true } }`; `realtime.setAuth()` with the session before subscribing; listens for broadcast events `changed` and `reaction` and presence sync; tracks `{ player_id }` once subscribed; `onStatus(false)` on `CHANNEL_ERROR`, `TIMED_OUT` or `CLOSED`, and it resubscribes with backoff (1 s, 2 s, 5 s, then every 10 s).

- [ ] **Step 1: Write the failing tests** (`partyApi.test.ts`: a table of every method against its RPC name and `p_` arguments; `clock.test.ts`: a device clock 40 s fast still gives 30 for a deadline 30 s ahead of `serverNow`; `realtime.test.ts` against a fake channel object; `useLobby.test.tsx`: one test per behaviour bullet above, including "a tick is sent 2.2 s after the deadline by the server's clock with the device clock 40 s fast", "three broadcasts together cause one fetch", "an older state never replaces a newer one", "unmount does not leave").
- [ ] **Step 2: Run `npm test`.** Expected: FAIL on the new files.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS, and the build's main chunk has not grown by more than 15 kB (Realtime ships with the lazily loaded Supabase chunk).
- [ ] **Step 5: Commit** (`add the party api, lobby channel and lobby hook`).

### Task 6: Create or join page and the lobby

**Files:**
- Create: `src/features/party/PartyHomePage.tsx`, `src/features/party/PartyPage.tsx`, `src/features/party/LobbyView.tsx`, `src/features/party/LobbySettings.tsx`, `src/features/party/PlayerList.tsx`, `src/features/party/modeText.ts`, tests beside each
- Modify: `src/app/routes.tsx` (`/party` inside the layout, title "Party"; `/party/:code` outside the layout, title "Party"), `src/app/AppLayout.tsx` (a "Party" link after Streak), `src/main.tsx` (wraps the app in `PartyProvider` with `party`)

**Interfaces:**
- Consumes: Task 5's `useLobby`, `PartyApi`, `MODE_LIMITS`, `fakeParty`; `useOnline`, `RequireOnline`, `useApi().listMaps`.
- Produces: `PartyPage` renders `LobbyView` while `state.match` is null and the lobby is `open`, and otherwise `<MatchScreen />` from `src/party/MatchScreen.tsx`. Until Task 7 lands, this task creates that file as a placeholder that shows "Match in progress" (`data-testid="match-screen"`). `modeText.ts` exports `MODE_NAMES: Record<PartyMode, string>`, `MODE_RULES: Record<PartyMode, string>` (one or two sentences each, our own words) and `startBlocker(state: PartyState): string | null` (why Start is unavailable, or null).

Behaviour: `/party` needs the server. It offers "Start a party" (`data-testid="party-create"`: creates a Live Classic lobby on All Auckland with the default settings and opens `/party/<code>`) and a join form (`data-testid="party-code"`, `party-join`: six characters, upper-cased as typed, spaces ignored; opens `/party/<CODE>`). `/party/:code` joins on arrival: `unknown_lobby` says "No party has that code. Check it with whoever invited you."; `lobby_full` says "That party is full."; both link back to `/party`. The lobby shows the code large with a "Copy invite link" button (and the link in a read-only field), the players (`data-testid="lobby-player"`) with host mark, level, online dot from presence, ready mark and, in Team Duel, their team with a button to switch; a Ready toggle (`data-testid="lobby-ready"`); for the host the settings (mode with its rules text, online maps, movement, round time from 10 s to 10 min, rounds for Live Classic) and Start (`data-testid="lobby-start"`), disabled with the reason from `startBlocker` ("Duel needs exactly 2 players.", "Last One Standing needs at least 3 players.", "Each team needs a player.", and so on); for everyone else the same settings read-only with "Waiting for <host> to start". A note appears when some players are not ready, without blocking Start. "Leave party" (`data-testid="lobby-leave"`) leaves and returns to `/party`. A lost channel shows "Reconnecting…" without hiding the lobby. `actionError` codes show as an alert in plain words.

- [ ] **Step 1: Write the failing tests** (one per sentence above; `startBlocker` as a table over every mode at its minimum minus one, its maximum plus one, and valid counts).
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1280 px and 390 px of `/party` and of a lobby as host and as guest.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the party pages and lobby`).

### Task 7: Match screen and Live Classic

**Files:**
- Replace: `src/party/MatchScreen.tsx`
- Create: `src/party/match/MatchHud.tsx`, `src/party/match/Scoreboard.tsx`, `src/party/match/RoundResults.tsx`, `src/party/match/FinalStandings.tsx`, `src/party/match/ReactionBar.tsx`, `src/party/match/playerColours.ts`, `src/party/match/matchText.ts`, tests beside each

**Interfaces:**
- Consumes: `useLobby` (passed down from `PartyPage` as props: `state`, `offsetMs`, `actions`, `reactions`, `onlineIds`), `secondsLeft`, the Phase 1 seam (`PanoView`, `GuessMap`, `ResultMap`, `useStreetView`, `GuessPanel` and `Countdown` where they fit), `formatDistance`, `formatScore`.
- Produces for Task 8: `MatchScreen` renders, by `match.mode`, an optional mode panel from `src/party/modes/index.ts` (`modePanels: Partial<Record<PartyMode, { Status: ComponentType<ModeProps>; RoundNote: ComponentType<ModeProps> }>>`, with `ModeProps = { match: MatchState; me: string }`); this task creates `src/party/modes/index.ts` exporting an empty object. `Status` sits in the HUD during play; `RoundNote` sits above the results list. `playerColours.ts` exports `colourFor(index: number): string` (eight theme tokens, cycling) and `indexOfPlayer(match, playerId)`.

Behaviour: one `PanoView`, one `GuessMap` and one `ResultMap`, each mounted when first needed and then only hidden, for the life of the screen, across rounds and matches (the Phase 1 rule). In the guessing phase: the panorama for `target`, movement from the lobby's settings, the round clock from `deadline` and the clock offset (`data-testid="match-clock"`), the round number (`match-round`: "Round 2 of 5", or "Round 7" when `totalRounds` is null), a scoreboard strip of players with a tick on those who have guessed (`match-player`), and the guess map with a Guess button (`match-guess`) enabled once a pin is placed; after guessing, "Waiting for the others…" with the pin locked. A player not in the match (`iAmIn` false, eliminated, or a newcomer) sees the panorama and the scoreboard with "You’re watching this round." and no guess control. A panorama that fails with `not_found` calls `reportBad` once per round and location; `rate_limited` leaves the message "Street View has nothing to show here. Pin your best guess." In the results phase: the result map with the answer and every player's pin in their colour, labelled with their initial, a list ordered by round score (`match-result-row`: nickname, distance or "No guess", points) and the running totals, with "Next round in N" counting down from `phaseEndsAt`. When the match is over: final standings (`match-final`: place, nickname, total; winners marked), "You won!" or "<name> won" (or "Nobody was guessing, so the match was called off." when abandoned), the XP gained, and for the host "Back to lobby" (`match-rematch`), for others "Waiting for <host>…"; everyone has "Leave party". The reaction bar (`reaction-<kind>`, six buttons with a text label each) sends a reaction and shows incoming ones for 3 s beside the sender's name; it is announced politely to screen readers. Space or Enter presses Guess as in Phase 1. Phase changes are announced in a live region ("Round 2. 90 seconds.", "Results: you scored 4,200 points, second of four.").

- [ ] **Step 1: Write the failing tests** with `fakeParty`-driven states (a small builder `matchState(overrides)` in the test file): one per sentence above, plus "the panorama, guess map and result map mount once across two rounds and a rematch" (count mounts through the mock providers), "a changed deadline updates the clock", and "the clock is right with the device clock 40 s fast".
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1280 px and 390 px of guessing, waiting, results and final standings with four players.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the live match screen`).

### Task 8: Mode panels: Duel, Team Duel, Last One Standing, Suburb Survival

**Files:**
- Create: `src/party/modes/index.ts` (replaces the empty one), `src/party/modes/DuelPanel.tsx`, `src/party/modes/HealthBar.tsx`, `src/party/modes/StandingPanel.tsx`, `src/party/modes/SurvivalPanel.tsx`, tests beside each
- Modify: `src/party/match/RoundResults.tsx` and `src/party/MatchScreen.tsx` only where a mode needs data drawn on the result map (the suburb outline through `ResultMap`'s `areas`)

**Interfaces:**
- Consumes: Task 7's `modePanels` seam and `ModeProps`; `MatchState`, `RoundResult`.

Behaviour:
- **Duel and Team Duel.** `Status`: two health bars (`data-testid="health-bar"`, with the number, out of 6,000; the caller's side first) and the multiplier when above 1 ("Damage ×1.5"). When the first guess has shortened the deadline, the clock turns to the accent colour and a line says "<name> has guessed: 15 seconds left" (20 for Team Duel); detect it from a deadline earlier than `startedAt` + 3 s + limit. `RoundNote`: "<loser> takes 1,800 damage" with the bar animating down (no animation under `prefers-reduced-motion`), or "No damage this round." In Team Duel, players are grouped under their team and the bars are per team.
- **Last One Standing.** `Status`: "N players left" and, for an eliminated viewer, "You’re out. Watching the rest." `RoundNote`: "<name> is out." for each elimination of the round, naming two when there are two; eliminated players are struck through in the scoreboard.
- **Suburb Survival.** `Status`: each player's lives as three marks (`data-testid="lives"`, with a text alternative "2 lives"). `RoundNote`: "That was <suburb>." then per player a right or wrong mark; "farthest pin" beside the player who lost a life for distance from round 6; the result map draws the suburb outline.
- Every panel reads only the snapshot; none calls the api.

- [ ] **Step 1: Write the failing tests** (one per sentence, each from a hand-built `MatchState`).
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots of each mode's guessing and results views at 1280 px and 390 px.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the duel, elimination and survival panels`).

### Task 9: End-to-end tests and owner guide

**Files:**
- Create: `e2e-server/party.spec.ts`, `e2e-server/duel.spec.ts`
- Modify: `e2e-server/helpers.ts`, `README.md`

**Interfaces:**
- Consumes: the local stack and the Phase 2 end-to-end conventions (`playwright.server.config.ts`, fresh guest per browser context, answers from the mock panorama's `data-target`).

- [ ] **Step 1: Write the specs:**

```text
party:  A starts a party; B and C (their own browser contexts) join by code and by the invite link; all three see each
        other within 2 s without reloading (this proves the private broadcast end to end); B sets ready and A sees it;
        A changes the mode to Last One Standing and the others see the rules text change; A starts; everyone sees round 1;
        all guess (C farthest) and the results appear for everyone without waiting for the clock; C is out and watching;
        the match runs to a winner; A goes back to the lobby and everyone follows; a reaction from B shows for A.
        B reloads mid-round and is back in the same round with the pin state and clock intact.
        A fourth browser with no membership opening /party/ZZZZZZ sees the unknown-code message.
duel:   two players, round time 10 s: A pins the answer and B pins far away each round until B's health reaches 0
        (health bars fall, the multiplier shows from round 5 if it gets there); A sees "You won!", B sees A won;
        both profiles show the XP. One round is left to time out for B to prove the tick path in a browser.
```

- [ ] **Step 2: Run `npm run stack:up && PW_CHROMIUM_PATH=… npm run test:e2e:server -- --trace off`.** Expected: PASS on desktop and phone. Look at the saved screenshots of the lobby, a round, the results and the final standings at both sizes and fix anything plainly broken. When a spec fails because the product is wrong, fix the product at its root, pin it with a unit or server test, and list the fix in the report.
- [ ] **Step 3: Update `README.md`:** what party play is, how to invite people, the five modes in a sentence each, and the live checklist for Phase 3 (two devices in one party see each other, a round ends when everyone has guessed, a duel runs to a winner, a reload returns to the match). No new owner setup is needed.
- [ ] **Step 4: Run the whole gate:** `npm run lint && npm test && npm run build && npm run test:server && npm run test:e2e -- --trace off && npm run test:e2e:server -- --trace off`. Expected: PASS.
- [ ] **Step 5: Commit** (`add party end-to-end tests and document party play`).

## Rulings made while planning

- **Ready is advisory.** The host can start whenever the player counts fit; otherwise one idle guest could hold a party up, and a kick feature would be needed.
- **One snapshot RPC.** `get_lobby_state` returns the match inside the lobby state, so one fetch answers one broadcast. The spec's separate `get_match_state` is not built.
- **A member can take over from a host who is away.** Closing the page is not leaving, so the host would otherwise never pass on and nobody could start or go back to the lobby. The server notes when each member last asked for the state, and after 90 s without the host `claim_host` is open to the others.
- **`rematch` returns everyone to the lobby** rather than starting a new match directly, so the host can change mode or settings between matches.
- **A round has a 3 s lead-in** added to its deadline, since every player's clock starts before their panorama has loaded.
- **Duels are capped at 30 rounds, and any match with two empty rounds running is called off,** so abandoned matches end by themselves.
- **A dead panorama restarts the round for everyone** (twice a round at most). The spec covers only solo games.
- **Suburb Survival's simultaneous wipe-out is decided by the closest pin.** The spec does not say.
- **Live Classic ties** go to the smaller total distance, then are shared.
- **Joining mid-match is allowed but only to wait and watch the scoreboard;** spectating as a feature stays a non-goal.
