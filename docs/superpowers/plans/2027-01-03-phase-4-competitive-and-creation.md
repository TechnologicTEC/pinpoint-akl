# Competitive and Creation (Phase 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players climb a rated duel ladder, make and share their own Auckland maps, collect a medal for each suburb, play with friends, and can keep their progress with a Google sign-in; and every screen works on a small phone, from the keyboard and with a screen reader.

**Architecture:** A ranked match is the Phase 3 Duel in a hidden two-seat lobby that the queue creates, so the match engine and match screen are reused whole; the rating change hangs on the engine's `app.end_match`. Community maps are more rows in `app.maps`, with their own places in `app.locations`, so every solo and party mode plays them through the same dealing code. Medals are written by the two functions that score a round. Friends and the queue share one private Realtime topic per player, `player:<player id>`, which says only "look again".

**Tech Stack:** As Phase 3 (Supabase Postgres functions, PostGIS, pg_cron, Realtime private channels, `supabase-js`, Vitest, Playwright, the local Supabase CLI stack), plus Supabase Auth identity linking (Google, PKCE flow) and one new dev dependency, `@axe-core/playwright`.

**Spec:** `docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md` ("Ranked duels", "Map maker", "Friends", "Explorer medals", "Accounts", "Keys during a round", "Traffic assumption", "Platform rules"). Research: `docs/superpowers/research/2027-01-01-digest.md`, section `supabase-facts`. The "Global Constraints" of the Phase 2 and Phase 3 plans still bind; those that matter most are restated here.

## Global Constraints

- Original wording and design only. No other game's name, art, layout or wording in the product, code, comments or commits. Copy is NZ English.
- TypeScript `strict: true`, no `any` in exported signatures. Every control works from the keyboard, has a visible focus ring and is at least 44 px high; colours come from `src/ui/theme.css` tokens only. Only `src/online/client.ts` imports `@supabase/supabase-js`.
- **Applied migrations are never edited.** Every file `supabase/migrations/20270101*.sql` and `20270102*.sql` is live on the hosted project. Phase 4 adds `supabase/migrations/20270103000N00_<name>.sql`. An existing function is changed with `create or replace` and the same signature, starting from its **latest** definition: search every migration for it, as several have been replaced more than once and Phase 3's fix wave may have added a file after this plan was written.
- **Migrations meet existing rows.** New columns have defaults or are nullable. Nothing in a migration assumes an empty table.
- **Server layout:** tables and rule functions in schema `app`, row-level security on, no policies, no grants on tables; rule functions `security definer set search_path = ''` when a wrapper calls them, PostGIS written `extensions.…`; one `language sql security invoker` wrapper in `public` per API function; `revoke execute … from public, anon` then `grant execute … to authenticated` by full signature. Internal helpers get the revoke and no grant. Each file ends with `notify pgrst, 'reload schema';`.
- **Trust.** The caller comes from `app.uid()`. No function takes a score, rating, answer or the caller's identity from the client. A player id argument only ever names somebody else. Failures go through `app.fail(code)`.
- **Lock order:** the ranked queue's advisory lock, then `app.lock_moves` (players in id order), then lobby, then match, then game, then map, then profiles (in id order).
- **Realtime.** Broadcasts only through `realtime.send(payload, event, topic, true)` inside a definer function. Topic `player:<player uuid>` carries events `inbox` and `ranked` with the payload `{}`. Every function that broadcasts has a test that asserts on `realtime.messages`.
- **Google.** One panorama, one guess map and one result map for the life of a game or match screen. The map maker page is opened by a click and makes one map for its life and at most one panorama, and that only when the player asks for it. Looking a panorama up is free; showing one is not. Nothing Google returns is stored except panorama IDs, which are never logged, committed or shown in the interface. `/explore` and `/maps` use no Google map.
- **Free tiers only.** No feature that needs a paid plan, an email service or an always-on server.
- **`main` deploys on every push, before the migrations are applied.** Client code must work against the Phase 3 server: every new field of an existing shape is optional in TypeScript and its absence hides the feature; nothing outside a Phase 4 page calls a Phase 4 function unless the profile has the new fields.
- New error codes: `server_full`, `unknown_player`, `too_many_friends`, `invalid_name`, `invalid_place`, `place_too_close`, `map_full`, `not_enough_places`, `map_published`.
- Tests run on the local stack only, never the hosted project, and only one agent uses the stack at a time. The `data-testid` values named here are a contract with the end-to-end tests.
- Each task ends with `npm run lint && npm test && npm run build` passing (and `npm run test:server` for SQL tasks), then a commit.

## Review Focus

1. **Somebody tries to dodge a loss.** Leaving, closing the tab, joining a party or reporting Street View down while losing: leaving is a loss, an empty seat loses on health, and only two reports a day void a match. Pinned in Task 4.
2. **Two people press "Find a match" at the same instant, or one shuts the tab while queued.** One match is made, never two, and nobody is paired with a player who has gone. Pinned in Task 4.
3. **The winner leaves during the last results screen.** The result stands. Pinned in Task 4.
4. **A map changes under its players.** The maker edits, unpublishes or deletes a map while games and challenge links on it are open: those games finish. Pinned in Task 3.
5. **A five-place map with a dead panorama.** The round is replaced, not stuck. Pinned in Task 3.
6. **A script.** Thousands of games, maps, places or friend requests stop at a limit, and the site stops taking new data before the free database fills. Pinned in Tasks 2, 3 and 5.
7. **Coming back from Google the wrong way.** Cancelled, already used by another account, or never set up: the guest's progress is intact, the page says what happened, and the address is clean. Pinned in Task 11.
8. **A map maker farms their own map.** Games there earn no medals, score badges, streak record or leaderboard place. Pinned in Tasks 2 and 3.
9. **A 360 × 640 phone and a keyboard with no mouse.** Nothing scrolls sideways, no control is covered, and every feature can be finished. Pinned in Task 13.

## Rules (server)

**Limits.** At most 300 games started by a player in 24 hours, in every solo mode together (`rate_limited`). An hourly job records the database size; over 420 MB the site is full, and starting a game, challenge or match, making a map and adding a place fail with `server_full`. Unfinished classic and streak games are deleted after 30 days; unfinished daily and challenge games are kept, because deleting one would give its player a second go.

**Medals.** A player's best round score in each suburb: bronze from 2,500, silver from 4,000, gold from 4,750. Recorded by `submit_guess` (classic, daily and challenge games) and by `app.resolve_round` (every party mode and ranked duels), on official maps only, for the suburb of the location. Suburb Streak has no scores and records nothing.

**Community maps.** A map is a draft or published. A draft can be changed and is seen only by its maker. Publishing needs five verified places and sets the bounds: the rectangle around its places, widened equally on all sides to a 2,000 m diagonal when smaller, then to at least 1,000 m each way, and `scale_m` from it. A published map must be taken off the list before it can be changed. A place is the maker's own click, not the position Google returns, inside the `auckland` bounds, at least 30 m from the map's other places. At most 500 places a map, 20 maps a player, 10 new maps and 1,000 new places a player in 24 hours. Names are 3 to 40 characters: letters in any script, digits, single spaces and `' - & , . !`; descriptions are up to 140 characters with no line breaks and no `://`; neither may contain a blocked word once everything but letters and digits is removed. A community map is playable while it is published and has five verified places. Games on it give XP as usual, but no medals, no `perfect_round`, `big_game` or `streak_10`, no change to `best_streak` or to a profile's `best_score`, and no leaderboard. A reported place goes stale there once its maker or two different players have reported it. When nothing unused is left to swap in, a used place that has not been reported is dealt again. A match that runs out of places ends with the standings as they are (the Phase 3 rule).

**Ranked.** Mode `duel`, map `auckland`, movement `move`, 60 s. The allowed gap between two waiting players is `100 + 20 × seconds waited` rating points of whichever has waited longer, and any gap after 60 s; a searching player gets the closest rating, then the longest wait. A queued player not heard from for 15 s is dropped. The same two players are not paired more than five times in 24 hours. Elo: `E = 1 / (1 + 10^((theirs − mine) ÷ 400))`, change `round(32 × (S − E))` with `S` 1, 0.5 or 0, worked out once for the first player and negated for the second; no rating goes under 100. Divisions: bronze below 900, silver 900, gold 1,100, platinum 1,300, diamond 1,500. Leaving a live match is a loss. A match nobody plays (two empty rounds) changes nothing. A match in which a player reports Street View down is void: no rating change and no XP; from a player's third report in 24 hours it counts as leaving. The season is the calendar month in `Pacific/Auckland`; its board lists the 50 highest current ratings among players with a rated match that month.

**Friends.** At most 100 friends, 20 requests in 24 hours and one invitation to the same friend each 30 s. A declined request stays declined: the sender sees it as waiting, and only the decliner can reopen it, by asking themselves. Two people who ask each other are friends at once. An invitation lasts 10 minutes, or until the party closes, the sender leaves it or the friend joins it.

## RPC contract

All in `public`, granted to `authenticated` only, arguments named as shown.

```text
map           as Phase 2, plus kind: official|community      online: official 150+ places; community published and 5+
lobby         as Phase 3, plus ranked: boolean
match         as Phase 3, plus ranked: {voided, players:[{player_id, rating, division, change}]}|null
              rating is the one before the match until it is over, then the one after; change is null until then, 0 when void
summary       as Phase 2, plus medals: [{suburb_name, medal}]   this game's best medal in each suburb, in round order
profile       as Phase 2, plus rating, division, medals:{gold,silver,bronze}, friendship: none|friend|asked|asked_me|null,
              and for the caller alone (null otherwise) is_guest: boolean, friends: int, friend_requests: int
division      bronze|silver|gold|platinum|diamond            medal: bronze|silver|gold
community_map map + {author:{player_id, nickname}|null, plays, likes, liked, is_mine, published, published_at, created_at}
place         {id, lat, lng, suburb_name|null, stale: boolean}
ranked_status {status: idle|waiting|matched, rating, division, played, waited_s|null, gap|null, code|null, server_now}
              played: rated matches this season; gap null while waiting means anyone
friends       {friends:[{player_id, nickname, level, rating, division}],
               incoming:[{player_id, nickname, level, asked_at}], outgoing:[{player_id, nickname, asked_at}]}
inbox         {requests: int, invites:[{code, from:{player_id, nickname}, mode, map_name, sent_at}]}
```

| Function | Returns | Notes |
|---|---|---|
| `explorer_progress()` | `{suburbs:[{suburb_id, best_score}], available:[suburb_id]}` | The caller's. `available`: suburbs with a verified pool location. |
| `browse_maps(p_sort text, p_page int)` | `{maps:[community_map], page, has_more}` | `plays`, `likes` or `new`; 24 a page; playable maps only. Bad sort: `invalid_settings`. |
| `my_maps()` | `[community_map]` | Drafts too, newest first. |
| `get_map(p_slug text)` | `community_map` | A published map, or the caller's own draft; `unknown_map` otherwise and for official maps. |
| `create_map(p_name text, p_description text)` | `community_map` | `invalid_name`, `rate_limited`, `server_full`. |
| `update_map(p_slug text, p_name text, p_description text)` | `community_map` | Own maps. `map_published`. |
| `get_map_draft(p_slug text)` | `{map: community_map, places:[place]}` | Own maps only, oldest place first. |
| `add_map_place(p_slug text, p_lat float8, p_lng float8, p_pano_id text)` | `{place, location_count}` | `invalid_place`, `place_too_close`, `map_full`, `map_published`, `rate_limited`, `server_full`. |
| `remove_map_place(p_slug text, p_place_id bigint)` | `{location_count}` | `map_published`. An unknown place changes nothing. |
| `publish_map(p_slug text, p_published boolean)` | `{map: community_map, new_badges:[badge]}` | `not_enough_places`. First publication gives `first_map`. |
| `delete_map(p_slug text)` | `true` | Hidden from everyone at once; rows go when nothing refers to them. |
| `like_map(p_slug text, p_liked boolean)` | `{likes, liked}` | `not_allowed` for one's own. |
| `ranked_enqueue()` | `ranked_status` | Leaves any party. In a live match: a ranked one answers `matched`, a party one `match_running`. `no_locations`. |
| `ranked_status()` | `ranked_status` | The heartbeat, every 3 s while waiting. Pairs the caller when it can. |
| `ranked_cancel()` | `ranked_status` | `matched` if a match was made first. |
| `ranked_board()` | `{season:'2027-01', entries:[{rank, player_id, nickname, rating, division, played, won, is_me}], me: entry|null}` | |
| `match_report_down(p_match_id uuid)` | `state` | Street View is not available. Ranked only (`not_allowed`), a player still in, a live and undecided match; otherwise the state unchanged. |
| `friend_request(p_nickname text)` | `friends` | Exact name, any case. `unknown_player` (also for oneself), `too_many_friends`, `rate_limited`. |
| `friend_answer(p_player_id uuid, p_accept boolean)` | `friends` | `unknown_player` when nothing is waiting. |
| `friend_remove(p_player_id uuid)` | `friends` | A friend, or one's own request. |
| `get_friends()` | `friends` | |
| `friend_invite(p_player_id uuid)` | `true` | To the party the caller is in. `not_in_lobby`, `unknown_player` (not a friend), `lobby_full`, `rate_limited`, `not_allowed` (from a ranked match). |
| `get_inbox()` | `inbox` | |
| `dismiss_invite(p_code text)` | `inbox` | |

Unchanged signatures with new behaviour: `start_game`, `start_streak`, `create_challenge`, `create_lobby`, `update_lobby` (community maps, limits); `leaderboard` (`unknown_map` for a community map); `join_lobby` (`unknown_lobby` for a ranked one unless a member); `rematch` (`not_allowed` in a ranked lobby).

## File Map

| Path | Responsibility | Task |
|---|---|---|
| `src/lib/*Types.ts`, `src/lib/types.ts`, `src/online/{client,supabaseApi,partyApi,realtime}.ts`, `src/test/helpers.ts`, `src/app/*`, `src/party/LeaveButton.tsx`, `src/features/party/modeText.ts`, stub pages | Plumbing: every Phase 4 type, method, route and error text | 1 |
| `supabase/migrations/20270103000100_limits.sql`, `20270103000200_explorer.sql`, `server-tests/{limits,explorer}.test.ts` | Limits, clean-up, medals | 2 |
| `supabase/migrations/20270103000300_community_maps.sql`, `server-tests/communityMaps.test.ts` | Community maps | 3 |
| `supabase/migrations/20270103000400_ranked.sql`, `server-tests/ranked.test.ts` | Queue, ratings, season board | 4 |
| `supabase/migrations/20270103000500_friends.sql`, `server-tests/friends.test.ts` | Friends, invitations, inbox | 5 |
| `src/map/*` | Editor map, crosshair | 6 |
| `src/features/maps/*`, `src/features/play/*`, `src/features/challenge/*`, `src/features/streak/*`, `src/features/party/LobbySettings.tsx`, `src/api/hybridApi.ts` | Map pages and playing community maps | 7 |
| `src/pano/*`, `src/game/*` | Mark and step-back keys, HUD, result screens | 8 |
| `src/features/ranked/*`, `src/party/*` (not `LeaveButton.tsx`), `src/features/party/PartyPage.tsx` | Ranked page, ranked match, match-screen follow-ups | 9 |
| `src/features/friends/*`, `src/online/Inbox*.tsx`, `src/features/party/{LobbyView,PlayerList,InviteFriends}.tsx`, `src/app/AppLayout.tsx` | Friends, invitations | 10 |
| `src/online/account.tsx`, `src/online/client.ts`, `src/online/OnlineProvider.tsx`, `src/api/index.ts`, `src/main.tsx`, `src/features/profile/*`, `src/features/about/*` | Google sign-in, profile page | 11 |
| `src/features/explore/*` | Suburb medal map | 12 |
| `e2e-server/layout.spec.ts`, `.github/workflows/*`, any page | Phone, accessibility and polish; deploy order | 13 |
| `e2e-server/*.spec.ts`, `README.md` | End-to-end tests, owner guide | 14 |

## Execution Order

- **Before starting:** Phase 3 is released. The controller reads its close-out list in `HANDOFF.md` and adds whatever it left open, and is not named below, to Task 13's context file.
- **Round 1** (parallel): track `t` (Task 1), track `s` (Tasks 2, 3, 4, 5, in order; the only track that uses the local stack).
- **Round 2** (when Task 1 is merged; track `s` may still be running): track `m` (Tasks 6, 7), track `g` (Tasks 8, 9), track `p` (Tasks 10, 11), track `e` (Task 12). They build against the contract with fakes. Each owns the files its row in the File Map names and no others. `npm run test:e2e` needs port 4173 to itself, so a track that finds it taken waits and runs it again.
- **Round 3** (everything merged, one at a time, each may use the stack): Task 13, then Task 14.
- Then one whole-project review, one fix wave and the release: apply the five migrations to the hosted project (`dxankznwlqezzfgdrrot`) **before** pushing the release, check that `cron.job` holds `check-room`, `purge-old-games` and `purge-maps`, run both advisors, push, and give the owner "For the owner" below.

---

### Task 1: Phase 4 client plumbing

Adds every shared type, API method, route and error text at once, so that the later tracks never meet in these files.

**Files:**
- Modify: `src/lib/types.ts`, `src/lib/onlineTypes.ts`, `src/lib/partyTypes.ts`, `src/online/client.ts` (`SERVER_CODES` only), `src/online/supabaseApi.ts`, `src/online/partyApi.ts`, `src/online/realtime.ts`, `src/test/helpers.ts`, `src/features/party/testState.ts`, `src/party/match/testMatch.ts`, `src/features/party/modeText.ts`, `src/app/routes.tsx`, `src/app/AppLayout.tsx`, `src/features/party/LobbyView.tsx` and `src/party/match/FinalStandings.tsx` (the import of `LeaveButton` only), and their tests
- Create: `src/party/LeaveButton.tsx` (moved out of `LobbyView.tsx`), `src/features/ranked/RankedPage.tsx`, `src/features/maps/{MapsPage,NewMapPage,EditMapPage}.tsx`, `src/features/explore/ExplorePage.tsx`, `src/features/friends/FriendsPage.tsx` (stubs: the heading inside the page column, and `RequireOnline` around "Coming soon.")

**Interfaces (produces):**

```ts
// src/lib/types.ts
// MapInfo gains            kind?: 'official' | 'community'
// GameSummary gains        medals?: { suburbName: string; medal: Medal }[]
// GameErrorCode gains      the nine new codes
// PanoViewProps gains
undoSignal?: number;                          // a change takes the last step back
markSignal?: number;                          // a change marks the spot, or goes back to the mark and lifts it
onTrailChange?: (trail: PanoTrail) => void;
export type PanoTrail = { canUndo: boolean; marked: boolean };
export type Medal = 'bronze' | 'silver' | 'gold';
export type MapPlace = { id: number; lat: number; lng: number; suburbName: string | null; stale: boolean };
export interface EditorMapProps {
  bounds: Bounds; places: MapPlace[]; draft: LatLng | null; selectedId: number | null;
  onPick: (at: LatLng) => void; onSelect: (id: number) => void; disabled?: boolean;
}

// src/lib/onlineTypes.ts
export type Division = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';
// Profile gains, all optional: rating, division, medals: Record<Medal, number>, friendship, isGuest, friends, friendRequests
export type CommunityMap = MapInfo & { author: { playerId: string; nickname: string } | null; plays: number; likes: number;
  liked: boolean; isMine: boolean; published: boolean; publishedAt: string | null; createdAt: string };
export type MapSort = 'plays' | 'likes' | 'new';
export type ExplorerProgress = { suburbs: { suburbId: string; bestScore: number }[]; available: string[] };
export type RankedStatus = { status: 'idle' | 'waiting' | 'matched'; rating: number; division: Division; played: number;
  waitedS: number | null; gap: number | null; code: string | null; serverNow: string };
export type RankedEntry = { rank: number; playerId: string; nickname: string; rating: number; division: Division;
  played: number; won: number; isMe: boolean };
export type RankedBoard = { season: string; entries: RankedEntry[]; me: RankedEntry | null };
export type Friends = { friends: { playerId: string; nickname: string; level: number; rating: number; division: Division }[];
  incoming: { playerId: string; nickname: string; level: number; askedAt: string }[];
  outgoing: { playerId: string; nickname: string; askedAt: string }[] };
export type Inbox = { requests: number; invites: { code: string; from: { playerId: string; nickname: string };
  mode: PartyMode; mapName: string; sentAt: string }[] };
// OnlineApi gains
explorerProgress(): Promise<ExplorerProgress>;
browseMaps(sort: MapSort, page: number): Promise<{ maps: CommunityMap[]; page: number; hasMore: boolean }>;
myMaps(): Promise<CommunityMap[]>;
getMap(slug: string): Promise<CommunityMap>;
createMap(name: string, description: string): Promise<CommunityMap>;
updateMap(slug: string, name: string, description: string): Promise<CommunityMap>;
getMapDraft(slug: string): Promise<{ map: CommunityMap; places: MapPlace[] }>;
addMapPlace(slug: string, at: LatLng, panoId: string): Promise<{ place: MapPlace; locationCount: number }>;
removeMapPlace(slug: string, placeId: number): Promise<{ locationCount: number }>;
publishMap(slug: string, published: boolean): Promise<{ map: CommunityMap; newBadges: Badge[] }>;
deleteMap(slug: string): Promise<void>;
likeMap(slug: string, liked: boolean): Promise<{ likes: number; liked: boolean }>;
rankedEnqueue(): Promise<RankedStatus>; rankedStatus(): Promise<RankedStatus>; rankedCancel(): Promise<RankedStatus>;
rankedBoard(): Promise<RankedBoard>;
friendRequest(nickname: string): Promise<Friends>; friendAnswer(playerId: string, accept: boolean): Promise<Friends>;
friendRemove(playerId: string): Promise<Friends>; getFriends(): Promise<Friends>;
friendInvite(playerId: string): Promise<void>; getInbox(): Promise<Inbox>; dismissInvite(code: string): Promise<Inbox>;

// src/lib/partyTypes.ts
// LobbyInfo gains          ranked?: boolean
// MatchState gains         ranked?: { voided: boolean; players: { playerId: string; rating: number; division: Division; change: number | null }[] } | null
// PartyApi gains
reportDown(matchId: string): Promise<PartyState>;
/** Listens on the player's own private topic. Returns a function that stops listening. */
subscribePlayer(handlers: { onInbox?(): void; onRanked?(): void; onStatus?(connected: boolean): void }): () => void;

// src/online/realtime.ts: LobbyChannels gains
openPlayer(playerId: () => Promise<string>, handlers: Parameters<PartyApi['subscribePlayer']>[0]): () => void;
// src/party/LeaveButton.tsx
export function LeaveButton(props: { leave: () => Promise<void>; to?: string; label?: string }): JSX.Element;  // '/party', 'Leave party'
```

`openPlayer` shares the connect, retry and removal code of `open`, on the topic `player:<id>` with `{ config: { private: true } }`, and tracks no presence. Routes, inside the layout: `/ranked` "Ranked duels", `/maps` "Maps", `/maps/new` "New map", `/maps/:id/edit` "Edit map" (`:id` is the slug), `/explore` "Explore", `/friends` "Friends". The header's links become Play, Daily, Streak, Party, Ranked, Maps, Explore, Leaderboards, then the nickname; they collapse into the menu below 1,024 px rather than 640. `actionErrorText` gains plain words for each new code and for `not_enough_players`, `too_many_players` and `bad_teams`; `MODE_RULES` gains the two rules it leaves out (a level score in Last One Standing goes against the later guess; in Suburb Survival the closest pin survives when a round would put everyone out). `fakeOnline` and `fakeParty` gain every new method; `subscribePlayer` is a no-op there.

- [ ] **Step 1: Write the failing tests:**

```ts
// supabaseApi.test.ts and partyApi.test.ts: extend the tables of method → RPC name and p_ arguments with every new method, e.g.
[(api) => api.addMapPlace('abcd2345', { lat: -36.85, lng: 174.76 }, 'x'), 'add_map_place',
  { p_slug: 'abcd2345', p_lat: -36.85, p_lng: 174.76, p_pano_id: 'x' }],
[(api) => api.friendAnswer('p2', false), 'friend_answer', { p_player_id: 'p2', p_accept: false }],
[(api) => api.browseMaps('likes', 2), 'browse_maps', { p_sort: 'likes', p_page: 2 }],
// realtime.test.ts
it('opens player:<id> privately, passes on inbox and ranked, and tracks nobody', …);
it('opens the player channel again with the same waits after it drops', …);
// client.test.ts
it.each(NEW_CODES)('passes on the server’s %s', …);
// App.test.tsx
it('has the eight links in order, and each new route shows its heading and sets its title', …);
// AppLayout: a profile without friends or rating (the Phase 3 server) renders as before
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL on the new cases.
- [ ] **Step 3: Implement**, then check header screenshots at 360, 1,023, 1,024 and 1,280 px with a 20-character nickname: nothing overflows.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the phase 4 client plumbing`).

### Task 2: Limits, clean-up and explorer medals

**Files:**
- Create: `supabase/migrations/20270103000100_limits.sql`, `supabase/migrations/20270103000200_explorer.sql`, `server-tests/limits.test.ts`, `server-tests/explorer.test.ts`
- Modify: `server-tests/fixtures.ts` (`resetPool` also clears the new tables), `server-tests/games.test.ts` (the exact summary and profile shapes)

**Interfaces:**
- Consumes (Phases 2 and 3, take the latest definitions): `app.create_game(int, text, jsonb, bigint[], bigint)`, `app.create_challenge(text, jsonb)`, `app.submit_guess(uuid, int, float8, float8)`, `app.get_summary(uuid)`, `app.resolve_round(app.matches)`, `app.profile_json(uuid, uuid)`, `app.suburb_at`, tables `app.games`, `app.game_rounds`, `app.match_guesses`, `app.match_rounds`, `app.locations`, `app.maps`; helpers from `server-tests/helpers.ts`, `fixtures.ts`, `party.ts`.
- Produces `app.site_state(id boolean primary key default true check (id), db_bytes bigint not null default 0, checked_at timestamptz not null default now())` with its one row; `app.check_room() returns void` (stores `pg_database_size(current_database())`; job `check-room`, minute 45 of each hour); `app.need_room() returns void` (`server_full` when `db_bytes > 420 * 1024 * 1024`).
- Replaces `app.create_game` (calls `app.need_room()`, locks the caller's profile `for no key update`, then `rate_limited` at 300 games created in 24 hours) and `app.create_challenge` (calls `app.need_room()`).
- Produces `app.purge_old_games() returns int` (job `purge-old-games`, 15:20 UTC daily).
- Produces `app.explorer_progress(player_id uuid references app.profiles on delete cascade, suburb_id text references app.suburbs on delete cascade, best_score int not null, updated_at timestamptz not null default now(), primary key (player_id, suburb_id))`; `app.medal_for(p_score int) returns text` (null under 2,500); `app.record_round(p_player uuid, p_location_id bigint, p_map_id int, p_score int) returns void` (does nothing for a score of 0, a location with no suburb or a community map; never lowers a best); `app.backfill_explorer() returns int`, called once by the migration, which fills the table from every answered round of finished and unfinished solo games and from `app.match_guesses`.
- `app.submit_guess` and `app.resolve_round` call `app.record_round`; `app.get_summary` gains `medals`; `app.profile_json` gains `medals`; `explorer_progress()` and its wrapper.
- Both jobs are scheduled in the guarded `do` block style of the earlier migrations.

- [ ] **Step 1: Write the failing tests:**

```ts
// limits.test.ts
test('the 301st game in 24 hours fails with rate_limited, in start_game and start_streak alike', async () => {
  // postgres inserts 300 games for u, created an hour ago; both calls fail; with them 25 hours old both work
});
test('starts at the same time cannot pass the limit together', …);               // 299 rows, overlap() of 3: one succeeds
test('a full database refuses new games, streaks and challenges with server_full, and lets a game under way finish', …);
test('check_room stores the size of the database', …);                           // db_bytes > 1e6
test('purge_old_games deletes unfinished classic and streak games over 30 days old, and nothing else', async () => {
  // kept: a finished one, a 29-day-old one, an unfinished daily and an unfinished challenge, each 31 days old
});
test('the three jobs so far are scheduled once each', …);                        // cron.job names
// explorer.test.ts
test.each([[0, null], [2499, null], [2500, 'bronze'], [3999, 'bronze'], [4000, 'silver'], [4749, 'silver'], [4750, 'gold'], [5000, 'gold']])(
  'a score of %i is worth %s', …);
test('a solo round records its score for the suburb of the place, whatever suburb the pin is in', …);
test('only a better score replaces the best, and no guess records nothing', …);
test('a daily and a challenge record too; a streak does not', …);
test('a party round records for everyone who guessed, once it resolves, and not for a guess a restart threw away', …);
test('a location in no suburb records nothing', …);
test('the summary lists the best medal of each suburb in the game', …);          // two rounds in one suburb: one entry
test('explorer_progress returns the caller’s bests and the suburbs that can be played', …);
test('the profile counts medals, each suburb under its best only', …);           // {gold:1, silver:0, bronze:2}
test('backfill_explorer rebuilds the same rows from the games played', async () => {
  // play, copy the table, delete it, run app.backfill_explorer(), compare
});
```

- [ ] **Step 2: Run `npm run test:server -- limits explorer`.** Expected: FAIL, `explorer_progress does not exist`.
- [ ] **Step 3: Write the two migrations.**
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS, including every earlier test.
- [ ] **Step 5: Commit** (`limit new games, purge old ones and record explorer medals`).

### Task 3: Community maps on the server

**Files:**
- Create: `supabase/migrations/20270103000300_community_maps.sql`, `server-tests/communityMaps.test.ts`
- Modify: `server-tests/fixtures.ts` (`makeMap(owner: string, places?: LatLng[], opts?: { publish?: boolean }): Promise<string>` returns the slug; the default is five places 500 m apart in `central` with `mockPanoId` ids; `resetPool` also clears community maps), `server-tests/games.test.ts` and `server-tests/foundation.test.ts` where a map's exact shape is asserted

**Interfaces:**
- Consumes: `app.need_room()`, `app.record_round`, `app.random_slug()`, `app.blocked_words`, `app.award_badge`, `app.haversine_m`, `app.suburb_at`, `app.may_mark_stale(uuid)`.
- Alters `app.maps`: `published_at timestamptz`, `created_at timestamptz not null default now()`, `removed_at timestamptz`, and an index on `owner`. Produces tables `app.map_likes(map_id, player_id, liked_at, primary key (map_id, player_id))`, `app.map_players(map_id, player_id, primary key (map_id, player_id))`, `app.location_reports(location_id, player_id, reported_at, primary key (location_id, player_id))`, all cascading from both sides; indexes on `app.game_rounds (location_id)` and `app.match_rounds (location_id)`.
- Places are rows of `app.locations` with `source = 'community'` and `ext_id` null, each on one map. They are never put on an official map, and `app.deal_locations` still reads `app.map_locations`.
- Produces `app.valid_map_text(p_text text, p_min int, p_max int) returns boolean`; `app.own_map(p_slug text) returns app.maps` (locked `for no key update`; `unknown_map` unless the caller owns it and it is not removed); `app.own_draft(p_slug text)` (as it, and `map_published`); `app.playable_map(p_slug text) returns app.maps` (`unknown_map` for none, a draft or a removed one; `no_locations` when not online); `app.community_map_json(m app.maps, viewer uuid) returns jsonb`; `app.set_map_bounds(p_map_id int) returns void`; `app.refresh_location_maps(p_location_id bigint) returns void` (recounts only the maps that place is on); `app.mark_stale(p_location_id bigint, p_player uuid) returns void`; `app.deal_replacement(p_map_id int, p_used bigint[], p_bad bigint[], p_need_suburb boolean) returns bigint`; `app.purge_maps() returns int` (job `purge-maps`, 15:40 UTC daily).
- Replaces: `app.map_json` (`kind`, and the community rule for `online`), `app.deal_locations` (150 verified for an official map, 5 for a community one), `app.start_game`, `app.start_streak`, `app.create_challenge`, `app.check_lobby_choices` (all through `app.playable_map`), `app.leaderboard` (official maps only), `app.finish_game` and `app.end_match` (insert into `app.map_players` and set `plays` to its count, leaving out the maker; the badge and `best_streak` rules above), `app.report_bad_location` and `app.match_report_bad` (`app.deal_replacement`, `app.mark_stale`), `app.refresh_map_counts` (community maps as well, for the pool page's recheck).
- Widening the bounds: with width `w` and height `h` in metres and `w² + h² < 2000²`, each side moves out by `p = (√(2 × 2000² − (w − h)²) − (w + h)) ÷ 4` metres; `scale_m` is the larger of 2,000 and the diagonal by `app.haversine_m`.

- [ ] **Step 1: Write the failing tests in `server-tests/communityMaps.test.ts`:**

```ts
test('create_map makes a draft only its maker can see', …);                     // get_map: unknown_map for b; not in browse_maps
test.each(['ab', 'x'.repeat(41), ' Lead', 'Two  spaces', 'Tab\there', 'Emoji 😀', '', null])('the name %j fails with invalid_name', …);
test.each(['Māngere’s Corners'.replace('’', "'"), 'Bays & Beaches', 'St. Heliers - Kohi'])('the name %j is fine', …);
test('a blocked word is refused in a name or a description however it is spaced or punctuated', …);
test('a description over 140 characters, with a line break or with :// is refused', …);
test('an 11th map in a day and a 21st map fail with rate_limited', …);
test('add_map_place stores the clicked point, its suburb and the panorama id', …);
test.each([
  ['outside the All Auckland bounds', 'invalid_place'], ['with no panorama id', 'invalid_place'],
  ['with a panorama id of 129 characters or with a space', 'invalid_place'], ['29 m from another place', 'place_too_close'],
  ['to a published map', 'map_published'], ['to somebody else’s map', 'unknown_map'], ['as the 501st place', 'map_full'],
])('a place %s fails with %s', …);
test('places added at the same time cannot pass 500 or come within 30 m together', …);
test('publish_map needs five places, puts the map on the list and gives first_map once', …);
test('the bounds are the rectangle of the places and the scale its diagonal', …);
test('five places within 100 m get a 2,000 m diagonal around the same centre', …);   // toBeCloseTo(2000, 0), centre within 1 m
test('a published map must be unpublished to be changed, and can be published again', …);
test('browse_maps sorts by plays, likes or newest, 24 a page, without drafts and maps under five places', …);
test('like and unlike count each player once; liking your own fails with not_allowed', …);
test('plays counts the different players who finished a game or match there, without the maker', …);
test('a community map plays in start_game, start_streak, create_challenge and every party mode', …);
test('a draft or a deleted map cannot be started: unknown_map', …);
test('games there give XP and first_game, but no medal, no score badge, no best streak and no leaderboard', …);
test('a duel on a five-place map ends after the fifth round with the higher health winning', …);
test('a dead panorama on a five-place map deals a used place again, never a reported one, solo and live', …);
test('a place goes stale after its maker’s report or two different players’, and then is not dealt', …);
test('the pool page’s recheck brings a stale community place back and recounts its map', …);
test('a game and a challenge on a map that is unpublished, edited or deleted meanwhile can still be finished', …);
test('purge_maps removes deleted maps nothing refers to, drafts without an owner and places on no map that nothing refers to', …);
test('a maker who is purged leaves the published map behind with author null', …);
test('official maps deal, count and list as before', …);                          // list_maps: eight, kind official
```

- [ ] **Step 2: Run `npm run test:server -- communityMaps`.** Expected: FAIL.
- [ ] **Step 3: Write `20270103000300_community_maps.sql`.** `remove_map_place` only takes the place off the map, so that open games and challenges keep it; `app.purge_maps` deletes it when no round and no challenge's `location_ids` holds it.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add community maps`).

### Task 4: Ranked duels on the server

**Files:**
- Create: `supabase/migrations/20270103000400_ranked.sql`, `server-tests/ranked.test.ts`
- Modify: `server-tests/party.ts` (types; `pairUp(a: string, b: string): Promise<State>` enqueues both and returns the match state), `server-tests/elimination.test.ts`, `server-tests/fixtures.ts`

**Interfaces:**
- Consumes: `app.lock_moves(uuid)`, `app.add_member`, `app.remove_member`, `app.leave_match`, `app.end_match`, `app.mode_setup`, `app.mode_is_over`, `app.start_round`, `app.deal_match_location`, `app.member_match`, `app.still_in`, `app.touch_lobby`, `app.state_json`, `app.match_json`, `app.match_guess`, `app.profile_json`, `app.can_use_topic`, `app.need_room()`.
- Alters: `app.lobbies.ranked boolean not null default false`; `app.matches.ranked`, `app.matches.voided` (the same); `app.match_players.rating_before int`, `rating_after int`. Produces tables `app.ranked_queue(player_id uuid primary key references app.profiles on delete cascade, rating int, queued_at timestamptz, seen_at timestamptz)` and `app.rating_history(id bigint generated always as identity primary key, player_id uuid references app.profiles on delete cascade, match_id uuid, opponent_id uuid, result text check (result in ('win', 'loss', 'draw', 'void')), rating_before int, rating_after int, reported_down boolean not null default false, played_at timestamptz not null default now())` with indexes on `(player_id, played_at desc)` and `(played_at)`. `match_id` and `opponent_id` are not keys: the match is purged after a day and the history stays.
- Produces `app.division_for(p_rating int) returns text`; `app.elo_change(p_mine int, p_theirs int, p_result numeric) returns int`; `app.begin_match(l app.lobbies) returns void` (the second half of `app.start_match`, which now calls it; it calls `app.need_room()` and fails with `rate_limited` at 100 matches in one lobby); `app.pair_ranked(p_player uuid) returns void`; `app.rate_match(m app.matches, p_status text) returns void` (called by `app.end_match` after the ranking); `app.tell_player(p_player uuid, p_event text) returns void` (`realtime.send('{}', p_event, 'player:' || p_player, true)`).
- A ranked lobby has `ranked` true, `created_by` `00000000-0000-0000-0000-000000000000` (so it does not count towards the daily 20), status `in_match` from the start, and is never `open`.
- Replaces `app.can_use_topic` (also true for `player:<the caller's id>`), `app.add_member` (also takes the player off the queue), `app.join_lobby`, `app.rematch`, `app.start_match`, `app.end_match`, `app.leave_match`, `app.match_guess`, `app.match_json`, `app.state_json` (`ranked`, and `server_now` from `clock_timestamp()`, which waiting for a lock does not make stale), `app.profile_json` (`rating`, `division`).
- `app.leave_match`: when the match is showing the results of a round after which `app.mode_is_over` is true, it ends the match first, so leaving then changes no result. This holds for party matches too.
- `app.match_guess`: a guess that reaches a round less than 1 s after a dead panorama restarted it fails with `round_over`; nobody can have seen the new street.

- [ ] **Step 1: Write the failing tests in `server-tests/ranked.test.ts`:**

```ts
test.each([[1000, 1000, 1, 16], [1000, 1000, 0, -16], [1000, 1200, 1, 24], [1200, 1000, 0, -24], [1000, 1200, 0.5, 8], [1000, 1000, 0.5, 0]])(
  'a %i against a %i with result %f changes by %i', …);
test.each([[899, 'bronze'], [900, 'silver'], [1099, 'silver'], [1100, 'gold'], [1300, 'platinum'], [1499, 'platinum'], [1500, 'diamond']])('%i is %s', …);
test('the first player waits; the second is matched at once, and the first is told', async () => {
  expect(await rpc(a, 'ranked_enqueue')).toMatchObject({ status: 'waiting', gap: 100, code: null, rating: 1000, division: 'silver' });
  const s = await rpc(b, 'ranked_enqueue');                     // matched, with the code of a party of two
  // a's topic player:<a> has one private row, event 'ranked', payload {}; ranked_status(a) has the same code
  // join_lobby(code) as a: lobby.ranked true, match.mode duel, map auckland, settings {move, 60, …}, phase guessing
  // match.ranked: {voided: false, players: [{rating: 1000, division: 'silver', change: null} ×2]}
});
test('the closest rating is chosen, then the longest wait', …);                 // 1000 searching among 1090, 1030, 970 (longer)
test('the gap opens by 20 a second, and after 60 s anyone will do', …);         // 1000 and 1300: not at 9 s, yes at 10 s; 1000 and 2500 at 60 s
test('a player not heard from for 15 s is not matched and is taken off the queue', …);
test('ten players who enqueue at once make five matches, with nobody in two', …);
test('two who have met five times in 24 hours are not paired again until later', …);
test('ranked_cancel leaves the queue; after a match was made it answers matched', …);
test('enqueueing leaves an open party; during a party match it fails with match_running', …);
test('creating or joining a party leaves the queue', …);
test('a stranger cannot join a ranked lobby by its code', …);                   // unknown_lobby
test('rematch, update_lobby and start_match do nothing for a ranked lobby', …); // not_allowed, match_running, match_running
test('ranked matches do not use up the 20 parties a day', …);
test('a finished match moves both ratings by the same amount and writes two rows of history', …);
test('level after 30 rounds is a draw', …);
test('leaving is a loss for the leaver and a win for the other', …);
test('a player who stops guessing loses on health while the other plays on', …);
test('leaving after the deciding round changes nothing: the winner still wins, in a ranked and in a party duel', …);
test('two empty rounds leave both ratings as they were', …);
test('a Street View report voids the match: no change, no XP, both see voided true and change 0', …);
test('the third report in 24 hours counts as leaving', …);
test('a report after the deciding round, from an outsider or in a party match has no effect', …);
test('no rating goes under 100', …);
test('the season board has this Auckland month’s players by rating, with played and won, and my own rank', …);  // not last month's, not void ones
test('a guess within 1 s of a restarted round is refused with round_over', …);
test('a player can subscribe to their own player topic and to nobody else’s', …);    // as in realtime.test.ts
// elimination.test.ts
test('two go out with seven players left and one with six', …);
```

- [ ] **Step 2: Run `npm run test:server -- ranked elimination`.** Expected: FAIL.
- [ ] **Step 3: Write `20270103000400_ranked.sql`.** Pairing runs inside `ranked_enqueue` and `ranked_status`, one at a time under `pg_advisory_xact_lock(hashtextextended('ranked queue', 0))`, which is taken before anything else. `pair_ranked` takes `app.lock_moves` for both players in id order, deletes both queue rows, and gives up when it did not get two.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add ranked duels with ratings and a season board`).

### Task 5: Friends, invitations and the inbox on the server

**Files:**
- Create: `supabase/migrations/20270103000500_friends.sql`, `server-tests/friends.test.ts`
- Modify: `server-tests/realtime.test.ts`, `server-tests/fixtures.ts`, `server-tests/foundation.test.ts` (the profile's shape)

**Interfaces:**
- Consumes: `app.tell_player(uuid, text)`, `app.can_use_topic`, `app.division_for`, `app.level_for`, `app.profile_json`, `app.lobbies`, `app.lobby_players`.
- Produces tables `app.friendships(requester uuid, addressee uuid, status text check (status in ('pending', 'accepted', 'declined')), created_at timestamptz not null default now(), answered_at timestamptz, primary key (requester, addressee), check (requester <> addressee))` with a unique index on `(least(requester, addressee), greatest(requester, addressee))`; `app.friend_asks(id bigint generated always as identity primary key, player_id uuid, asked_at timestamptz not null default now())` (the daily count, which removing a request does not lower; rows over a day old are deleted on the next ask); `app.lobby_invites(lobby_id uuid references app.lobbies on delete cascade, from_id uuid, to_id uuid, sent_at timestamptz not null, primary key (lobby_id, to_id))`. Player columns cascade from `app.profiles`.
- Replaces `app.profile_json` (`friendship`, and for the caller `is_guest` from `auth.users.is_anonymous`, `friends`, `friend_requests`), keeping every field the earlier tasks added.
- `inbox` is broadcast to the person asked, to the one whose request is accepted, and to the one invited. A decline or a removal tells nobody.

- [ ] **Step 1: Write the failing tests in `server-tests/friends.test.ts`:**

```ts
test('a request by nickname in any case shows for both and tells the person asked', …);   // event inbox on player:<b>, payload {}
test.each([['a name nobody has', 'unknown_player'], ['your own name', 'unknown_player'], ['null', 'unknown_player']])('asking %s fails with %s', …);
test('asking twice changes nothing and tells nobody again', …);
test('accepting makes them friends of each other and tells the sender', …);
test('two who ask each other are friends at once, also when both ask in the same instant', …);
test('a declined sender still sees the request as waiting, and asking again reaches nobody', …);
test('the one who declined can ask later, and that works', …);
test('removing a friend removes both sides; either may ask again', …);
test('removing a declined request of one’s own does not make asking again reach them', …);
test('the 21st request in a day fails with rate_limited, also after removing the others', …);
test('with 100 friends, asking and accepting fail with too_many_friends', …);
test('answering a request that is not there fails with unknown_player', …);
test('an invitation reaches the friend’s inbox with the code, the mode and the map, and tells them', …);
test.each([['somebody who is not a friend', 'unknown_player'], ['from outside a party', 'not_in_lobby'], ['from a ranked match', 'not_allowed'],
  ['to a full party', 'lobby_full'], ['the same friend again within 30 s', 'rate_limited']])('inviting %s fails with %s', …);
test('an invitation goes after 10 minutes, when the party closes, when the sender leaves, and when the friend joins', …);
test('dismiss_invite removes one invitation and returns the rest', …);
test('get_profile of a friend says friend, of somebody asked says asked, of an asker says asked_me', …);
test('only I see is_guest, my friend count and my waiting requests', …);
test('a player who is purged disappears from every list', …);
// realtime.test.ts
test('a reaction carries player_id and kind and nothing else', …);
test('a signed-in player who is not in the lobby cannot be present in it', …);
test('the Auth settings say whether Google sign-in is on', async () => {         // the client relies on this shape
  const settings = await (await fetch(`${API_URL}/auth/v1/settings`, { headers: { apikey: ANON_KEY } })).json();
  expect(settings.external.google).toBe(false);
});
```

- [ ] **Step 2: Run `npm run test:server -- friends realtime`.** Expected: FAIL.
- [ ] **Step 3: Write `20270103000500_friends.sql`.** Removing one's own declined request hides it from `outgoing` by setting `answered_at` and keeping the row.
- [ ] **Step 4: Run `npm run test:server`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add friends, party invitations and the inbox`).

### Task 6: Editor map and crosshair

**Files:**
- Modify: `src/map/GoogleMap.tsx`, `src/map/MockMap.tsx`, `src/map/index.tsx`, and their tests

**Interfaces:**
- Consumes: `EditorMapProps`, `MapPlace` (Task 1), the existing `useGoogleMap`, `MapFrame`, `project.ts`.
- Produces `EditorMap(props: EditorMapProps)` from `src/map/index.tsx`, with the Google and mock implementations behind the same lazy import as the others.

Behaviour: one map for the component's life. Each place is a small disc (a stale one is ringed in the danger colour and marked "!"), the selected one is larger, the draft is a pin. A click on the map calls `onPick` with the clicked position; a click on a place calls `onSelect` with its id and not `onPick`. Adding or removing a place changes only its own marker: with 500 places nothing else is redrawn and the view does not move. The view is set from `bounds` once, and again only when they change. Street View is never offered. While the map has the keyboard focus, and only then, a crosshair marks its centre; the button "Put a place at the centre" (the guess map's is "Place pin at map centre") uses that point. The crosshair is drawn by us over the map, ignores the pointer and is hidden from screen readers. It appears on the guess map as well. The mock editor map (`data-testid="mock-editor-map"`, places `editor-place`, draft `editor-draft`) moves its crosshair with the arrow keys and picks with Enter.

- [ ] **Step 1: Write the failing tests:** one per sentence above for the mock and for Google against the existing fake `google` object, including "500 places then one more creates one marker", "a click on a place does not pick", "one map across changes of every prop", "the crosshair shows on the guess map while it or its button has the keyboard focus and not after a click".
- [ ] **Step 2: Run `npm test -- src/map`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the editor map and a crosshair for the keyboard`).

### Task 7: Map pages and playing community maps

**Files:**
- Replace: `src/features/maps/MapsPage.tsx`, `NewMapPage.tsx`, `EditMapPage.tsx`
- Create: `src/features/maps/CommunityMapCard.tsx`, `MapTextFields.tsx`, `PlaceList.tsx`, `useMapDraft.ts`, `mapText.ts`, tests beside each
- Modify: `src/features/play/PlayPage.tsx`, `src/features/play/useMaps.ts`, `src/features/play/useOpenNewGame.ts`, `src/features/play/useStartGame.ts`, `src/features/streak/useStartStreak.ts`, `src/features/streak/StreakPage.tsx`, `src/features/party/LobbySettings.tsx`, `src/features/challenge/ChallengePage.tsx`, `src/features/challenge/ChallengeButton.tsx`, `src/api/hybridApi.ts`, and their tests

**Interfaces:**
- Consumes: Task 1's `OnlineApi` methods and types; `EditorMap` (Task 6); `createVerifier()` and `PanoView` from `src/pano`; `useParty().createLobby`; `CopyLinkField`; `formatTimeLimit`, `MOVEMENT_LABELS`.
- Produces: `/play?map=<slug>` and `/streak?map=<slug>` open their pickers with that community map first and chosen; `/streak` also takes router state `{ mapSlug }`, as `/play` does (Task 8 sends it).

Behaviour:
- **`/maps`** needs the server. Tabs "Most played", "Most liked", "Newest" and "Yours" (kept in the address), cards (`data-testid="map-card"`) with name, "by <nickname>" (or "by a past player"), description, places, "Played by 12 players", likes, and a locator thumbnail; "Show more" for the next page. Each has "Play" (to `/play?map=`), "Play in a party" (makes a Live Classic party on it and opens it), a like toggle (`map-like`, `aria-pressed`, not on one's own) and "Copy link". "Yours" has the drafts with "Edit", and "Make a map" goes to `/maps/new` (`map-new`). An empty list says so and offers "Make a map".
- **`/maps/new`:** name and description, then "Create map" opens `/maps/<slug>/edit`. `invalid_name` is explained under the field it is about.
- **`/maps/:id/edit`:** the editor map on All Auckland, the list of places, name and description, "Publish" (`map-publish`) with the reason beside it while there are under five, and "Delete map" with a question first. A click on the map checks for Street View with `createVerifier()` at that point (25 m, Google's own outdoor imagery with a neighbour, as the pool page), showing "Checking for Street View…"; then `add_map_place` saves the click and the panorama id. Nothing there: "No Street View within 25 m of that spot. Try closer to a road." and nothing is saved. Street View failing: "Street View isn’t answering. Try again later." Clicks during a check are ignored. Choosing a place in the list or on the map selects it in both, with its suburb, "Remove", and "See the street" (`map-see-street`), which shows it in the page's one `PanoView`, made on the first press and then kept. A stale place says "Players say this street doesn’t load. Remove it, or add one nearby." A published map shows its settings read-only with "Take off the list to edit". Publishing says so, gives the link, and names a new badge. A map that is not yours, or is unknown, says so and links to `/maps`.
- **Playing:** the picker shows the community map with its maker above the official ones; a map that has gone says so and the official ones remain. Beside it, "Play Suburb Streak on this map" goes to `/streak?map=`. The party settings list "Your maps" (published) after the official ones and always name the party's own map; for a map of under 30 places a note says "This map has 7 places, so a match on it ends after 7 rounds at most." `rate_limited` and `server_full` from `start_game` on an official map fall back to a game in the browser, as the other failures do; on a community map and for streaks and challenges the page says "That’s a lot of games for one day. Try again tomorrow." or "The game server is full right now. Try an official map."
- **Follow-ups:** the picker and every other page take time limits from `formatTimeLimit` (so 60 s is "1 min" everywhere) and movement names from `MOVEMENT_LABELS`; the map list is fetched again when the site goes from connecting to online holding a list made without the server; a setting the host changes while the last one is being saved is kept and sent next; "Try again" puts the focus on the page's heading when the button goes.

- [ ] **Step 1: Write the failing tests** with `fakeOnline`: one per sentence above. Include "the coordinates sent are the click’s", "two quick clicks make one check", "no panorama until See the street, and one after three places" (count mounts), "60 s reads 1 min on the picker and the challenge page", and for `hybridApi` "a rate_limited start is played in the browser, a community map’s is not".
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1,280 px, 390 × 844 and 360 × 640 of the three pages with 0, 4 and 40 places and a 40-character name.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the map maker and community maps`).

### Task 8: Mark and step-back keys, and the solo result screens

**Files:**
- Modify: `src/pano/GooglePano.tsx`, `src/pano/MockPano.tsx`, `src/game/useStreetView.ts`, `src/game/useGameKeys.ts`, `src/game/Hud.tsx`, `src/game/GameScreen.tsx`, `src/game/Summary.tsx`, `src/game/streak/StreakSummary.tsx`, `src/game/Roadside.tsx`, and their tests
- Create: `src/game/ViewControls.tsx`, `src/game/NewBadges.tsx`, `src/game/useTrail.ts` (the trail's rules, without Google), tests beside each

**Interfaces:**
- Consumes: `PanoViewProps`'s `undoSignal`, `markSignal`, `onTrailChange`, `PanoTrail`, `GameSummary.medals` (Task 1).
- Produces for Task 9: `useStreetView` also returns `undoSignal`, `markSignal`, `onTrailChange`, `trail: PanoTrail`, `stepBack(): void`, `toggleMark(): void`; `useGameKeys` also takes `stepBack?` and `toggleMark?`; `ViewControls(props: { trail: PanoTrail; onReturnToStart?: () => void; onStepBack?: () => void; onToggleMark?: () => void })`, the group of view buttons both HUDs use (`return-to-start`, `step-back`, `mark-spot`).

Behaviour: **Z** ("Step back") returns to the panorama the player was on before, facing as they were, as many times as they have moved; going back to the start or to the mark counts as a move. **C** ("Mark this spot") marks the panorama and view; the next C ("Back to your mark") returns there and lifts the mark. Both work only in `move`, clear with each new street, and keep panorama ids in memory only. In `GooglePano` the trail follows `pano_changed`, ignores the changes the component makes itself when stepping back, and holds at most 200 steps. The sample view gains a "Walk on" button in `move` (`mock-walk`) that adds one to `data-step`, so that the trail can be tested. Buttons are disabled when there is nothing to do, with `aria-keyshortcuts` and a tooltip naming the key, as the others have; a screen reader hears "Spot marked." and "Back at your mark.". On a narrow screen the three view buttons are icons with names, 44 px square, and the two signs still fit 360 px without touching the clock.
- **Summary at 360 × 640:** all five round rows are visible or plainly scrollable: XP joins the total's line, new badges and the medal line ("Medals this game: gold in Ponsonby, bronze in Epsom", linking to `/explore`) move out of the sticky footer into the part that scrolls, and the lower edge of that part fades while there is more below it.
- **Streaks:** on a community map the summary says "Streaks on community maps don’t count towards your best." in place of the best. "Change map" returns to `/streak` with the same map chosen. Solo and streak summaries share `NewBadges`.

- [ ] **Step 1: Write the failing tests:**

```ts
// useTrail.test.ts
it('steps back through every move, last first, with the view each had', …);
it('a mark is returned to once and then lifted; returning is itself a step that can be undone', …);
it('a new street empties the trail and the mark', …);
// GooglePano.test.tsx: with the fake panorama firing pano_changed
it('undoSignal shows the previous panorama with its heading and pitch and does not record that as a move', …);
it('in nomove and nmpz neither signal does anything', …);
// useGameKeys / GameScreen
it('Z and C press the same as the buttons, and do nothing with Ctrl held or in a text field', …);
it('the buttons are not there in No moving and Fixed view', …);
// Summary
it('badges and medals are outside the sticky footer; the footer holds the total, the XP and the buttons', …);
it('a summary without medals (an older server, a browser game) has no medal line', …);
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots of a round and a summary with three new badges and two medals at 1,280 px, 390 × 844 and 360 × 640.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add mark and step-back keys and clear the small summary`).

### Task 9: Ranked page and ranked match

**Files:**
- Replace: `src/features/ranked/RankedPage.tsx`
- Create: `src/features/ranked/useRankedQueue.ts`, `DivisionBadge.tsx`, `SeasonBoard.tsx`, `divisions.ts`, `src/party/match/RankedResult.tsx`, tests beside each
- Modify: `src/party/useLobby.ts`, `src/party/MatchScreen.tsx`, `src/party/match/{MatchHud,FinalStandings,matchText,RoundResults}.tsx|ts`, `src/party/modes/{DuelPanel,StandingPanel}.tsx`, `src/features/party/PartyPage.tsx`, and their tests

**Interfaces:**
- Consumes: `rankedEnqueue`, `rankedStatus`, `rankedCancel`, `rankedBoard`, `subscribePlayer`, `reportDown`, `LeaveButton`, `MatchState.ranked` (Task 1); `ViewControls` and the new `useStreetView` and `useGameKeys` members (Task 8).
- Produces `divisions.ts`: `DIVISIONS: { slug: Division; name: string; from: number }[]`, `nextDivision(rating: number): { name: string; pointsAway: number } | null`; `DivisionBadge({ division, className? })`; `useRankedQueue(): { view: RankedView; find(): void; stop(): void }`; `useLobby`'s action `reportDown(): void`.

Behaviour:
- **`/ranked`** needs the server. It shows the player's rating (`ranked-rating`), division and how far the next one is ("84 points to Gold"), the rules in two sentences, including that leaving is a loss, and "Find a match" (`ranked-find`). While waiting: "Looking for an opponent…", the seconds waited, "Within 140 points" or "Anyone", "Keep this tab open", and "Stop looking" (`ranked-cancel`). `ranked_status` is asked every 3 s and at once on the topic's `ranked` event and when the tab is shown again; `matched` opens `/party/<code>`. An `idle` answer while waiting means the server gave up on a sleeping tab: the page joins the queue again if it is visible. Leaving the page stops looking. Arriving with router state `{ find: true }` starts looking at once. An answer of `matched` on arrival, for a match left by a reload, offers "Back to your match". The season board (`ranked-board`) below has the month's name, rank, nickname, division, rating, played and won, with the player's own row marked or added below.
- **A ranked match** is the Duel screen. Both ratings show by the health bars. The page's title is "Ranked duel". Reactions stay. At the end: the result, "Rating 1,016 (+16)" (`ranked-change`) with the division, and a line when it changed; "Find another match" (`ranked-again`) and "Leave" (to `/ranked`), and no "Back to lobby" or "Waiting for…". A void match says "No result. Street View wasn’t available, so nobody’s rating changed."
- **Street View down in a ranked match:** a `provider_down` from the panorama, in any phase, calls `reportDown` once a match. In a party match nothing is reported; the notice there stays as Phase 3 has it.
- **Leaving a live ranked match** from the screen asks first: "Leave? This match will count as a loss."
- **The new keys** work in a match as in a solo game.
- **Match-screen follow-ups:** a dead-street report that fails for lack of a connection is sent again once after 2 s; "Pin your best guess" goes once the guess is in; round notes are live regions that exist before their text; the health bar falls from no more than full; an eliminated player is told once that they are watching; the focus returns to the heading when the page's frame is built again.

- [ ] **Step 1: Write the failing tests** with fake timers, `fakeOnline` and `fakeParty`: one per sentence above. Include "a slow status answer after Stop looking changes nothing", "a match made while cancelling opens", "provider_down before, during and after a round reports once", "the panorama and maps are still made once", and "a party match has no ranked line anywhere".
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots at 1,280 px, 390 × 844 and 360 × 640 of the page idle and waiting, a round, and the three endings.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add the ranked page and ranked matches`).

### Task 10: Friends, invitations and the inbox

**Files:**
- Replace: `src/features/friends/FriendsPage.tsx`
- Create: `src/features/friends/AddFriend.tsx`, `src/features/friends/FriendButton.tsx`, `src/online/InboxProvider.tsx`, `src/online/InboxNotice.tsx`, `src/features/party/InviteFriends.tsx`, tests beside each
- Modify: `src/app/AppLayout.tsx`, `src/features/party/LobbyView.tsx`, `src/features/party/PlayerList.tsx`, `eslint.config.js` (`useInbox` and `useAccount` added to `allowExportNames`), and their tests

**Interfaces:**
- Consumes: the friend and inbox methods, `subscribePlayer`, `Profile.friends`, `Profile.friendRequests` (Task 1).
- Produces `InboxProvider` (mounted inside `AppLayout`), `useInbox(): { inbox: Inbox | null; refresh(): void; dismiss(code: string): void }`; `FriendButton({ player: { id: string; nickname: string }; friendship: Profile['friendship'] })` for Task 11's profile page (`friend-add`, `friend-accept`, or the words "Friends" or "Request sent").

Behaviour:
- **How an invitation arrives.** While a page with the site's header is open, a player with at least one friend listens on their own private topic and fetches `get_inbox` on every `inbox` event, on reconnecting and when the tab is shown again. A player with no friends opens no channel (the free plan has 200 connections) and sees a new request at the next page they open, from the profile's count. On the game, match and lobby screens nothing is shown or listened to; the inbox is fetched again on the way out. A profile without the new fields (the Phase 3 server) never asks.
- **The notice** (`inbox-notice`, `role="status"`) under the header: "<nickname> invited you to a party: Duel on West." with "Join" (to `/party/<code>`) and "Not now"; the newest first, one at a time, with "and 2 more". Waiting requests show as a count beside the nickname in the header ("2 friend requests", as text for a screen reader) and lead to `/friends`.
- **`/friends`:** add by nickname (`friend-name`, `friend-send`), requests to you (Accept, Decline), your friends with level and division, linking to their profiles, each with "Remove" and a question first, and the requests you have sent, with "Take back". A name nobody has: "No player has that name. Check the spelling, macrons included." Your own: "That’s you." Empty lists say what to do.
- **In a lobby:** "Invite friends" lists friends who are not in it, each with "Invite" (`invite-friend`), which becomes "Invited" for 30 s. With no friends it links to `/friends`. Nothing of it shows in a ranked lobby or on the Phase 3 server. "Start" is busy, and keeps the focus, while the match is being made.

- [ ] **Step 1: Write the failing tests:** one per sentence above. Include "no friends: no subscription", "one subscription across ten page changes", "an invitation that is gone by the time Join is pressed shows the party page’s own message", "the notice does not take the focus".
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots of the page, the notice and the lobby at 1,280 px, 390 × 844 and 360 × 640 with 20-character names.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS.
- [ ] **Step 5: Commit** (`add friends and party invitations`).

### Task 11: Keep my progress with Google, and the profile page

**Files:**
- Create: `src/online/account.tsx` (the API, its provider and `useAccount`), `src/online/googleReturn.ts`, `src/features/profile/AccountCard.tsx`, tests beside each
- Modify: `src/online/client.ts`, `src/online/OnlineProvider.tsx`, `src/api/index.ts`, `src/main.tsx`, `src/features/profile/ProfilePage.tsx`, `src/features/about/AboutPage.tsx`, and their tests

**Interfaces:**
- Consumes: `Profile.isGuest`, `medals`, `rating`, `division`, `friendship` (Task 1); `FriendButton` (Task 10).
- Produces:

```ts
// src/online/googleReturn.ts
export type GoogleReturn = { code: string } | { error: string } | null;
/** What Google's redirect left in the address, in its query or its hash. */
export function readGoogleReturn(location: Pick<Location, 'search' | 'hash'>): GoogleReturn;
// src/online/account.tsx
export type AccountOutcome = 'linked' | 'switched' | 'taken' | 'cancelled' | 'not_set_up' | 'failed';
export interface AccountApi {
  googleReady(): Promise<boolean>;        // asks the server once; false on any failure
  keepProgress(): Promise<void>;          // leaves for Google, to link this account
  switchAccount(): Promise<void>;         // leaves for Google, to sign in to the other account
  signOut(): Promise<void>;
  takeOutcome(): Promise<AccountOutcome | null>;   // how the last trip ended, once
}
export function useAccount(): AccountApi | null;      // null when no server is configured
```

- `createSupabase` gains `flowType: 'pkce'` (so that Google returns `?code=` in the query and never tokens in the hash, which belongs to the router; `detectSessionInUrl` stays false) and the auth calls `linkIdentity`, `signInWithOAuth`, `exchangeCodeForSession`, `signOut`. `createRpcClient` gains an option `before?: Promise<unknown>` that the first sign-in waits for, and `onNewPlayer?(): void`, called when it signs in a new guest in place of a session the server rejected.

Behaviour:
- **Leaving.** `keepProgress` calls `linkIdentity({ provider: 'google', options: { redirectTo } })` and `switchAccount` calls `signInWithOAuth` with the same, where `redirectTo` is the page's origin and path with no query or hash (`https://technologictec.github.io/pinpoint-akl/`). Before leaving, each notes in `localStorage` which one it was (`pinpoint.google`, `{ intent, at }`).
- **Returning.** `src/api/index.ts` reads the return as it loads, before the router exists, and at once replaces the address with the same path and `#/profile`. A code with no note, or a note over an hour old, is thrown away. Otherwise the code is exchanged before the first call to the server, so no new guest is signed in meanwhile. `identity_already_exists` is `taken`; `access_denied` is `cancelled`; anything else is `failed`, and the guest's session is untouched in all three.
- **Is it set up?** `googleReady` fetches `<url>/auth/v1/settings` with the publishable key and reads `external.google`. While that is not true the card is as it is now: "You’re playing as a guest, so your progress lives in this browser…", and no button. When Google is on but manual linking is off, pressing the button fails with `manual_linking_disabled` and the card says "Saving progress with Google isn’t switched on for this site yet." Nothing else in the site depends on it.
- **The card** (`account-card`, one's own profile only). A guest: "Keep my progress with Google" (`account-keep`) and a sentence that the same button finds the account again on another device. `taken`: "That Google account already has its own progress here. You can switch to it. This browser’s guest progress stays behind and isn’t merged." with "Switch to that account" (`account-switch`) and "Stay here". Linked: "Your progress is kept with Google." and "Sign out" (`account-sign-out`), which warns nothing is lost, signs out of this browser only, and reloads as a new guest. The outcome of a trip is announced and takes the focus once.
- **The profile page** also shows rating and division, medal counts linking to `/explore`, a link to `/friends` on one's own, and `FriendButton` on another player's.
- **The About page** says what Google sign-in adds: the server then keeps the name, email address and picture address that Google gives it, they are used only to sign in, and other players never see them.
- **A replaced session:** on `onNewPlayer` the provider fetches the profile again, so the header never keeps the old guest's nickname.

- [ ] **Step 1: Write the failing tests:**

```ts
// googleReturn.test.ts
it.each([['?code=abc', '', { code: 'abc' }], ['?error=access_denied', '', { error: 'access_denied' }],
  ['?error=server_error&error_code=identity_already_exists', '#error=server_error&error_code=identity_already_exists', { error: 'identity_already_exists' }],
  ['', '#error=access_denied&error_code=x', …], ['', '#/profile', null], ['?map=abcd2345', '#/play', null]])('reads %s%s', …);
// account.test.tsx, client.test.ts
it('asks for the page’s own address without query or hash as the way back', …);
it('exchanges the code before the first call, and signs in no guest', …);
it('a code without a note is dropped and the address still cleaned', …);
it('after a failed exchange the guest’s session and calls go on as before', …);
it('googleReady is false when the settings cannot be read, and is asked once', …);
it('a new guest in place of a rejected session refreshes the nickname in the header', …);
// AccountCard.test.tsx: one per sentence of "The card"; no button while googleReady is false or unanswered
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm run lint && npm test && npm run build && npm run test:e2e -- --trace off`.** Expected: PASS, the main chunk no more than 6 kB larger.
- [ ] **Step 5: Commit** (`let players keep their progress with Google`).

### Task 12: Explore page

**Files:**
- Replace: `src/features/explore/ExplorePage.tsx`
- Create: `src/features/explore/SuburbMap.tsx`, `SuburbTable.tsx`, `suburbShapes.ts`, `medals.ts`, tests beside each

**Interfaces:**
- Consumes: `explorerProgress()`, `Medal` (Task 1), `data/geo/suburbs.geojson?url` (as `usePoolRun` loads it: properties `id`, `name`, `kind`, `aliases`; 284 features, 1.3 MB).
- Produces `medals.ts`: `medalFor(score: number): Medal | null`, `MEDAL_FROM: Record<Medal, number>` (2,500, 4,000, 4,750), `nextMedal(score: number): { medal: Medal; from: number } | null`; `suburbShapes.ts`: `toShapes(features, size: { width: number; height: number }): { id: string; name: string; d: string }[]` (Mercator; points closer than half a unit to the last are dropped, so the whole map is under 250 kB of path data).

Behaviour: needs the server. It opens with "12 of 231 suburbs found" and the count of each medal (`explore-gold`, `explore-silver`, `explore-bronze`), the total being the suburbs that can be played. The map is our own SVG, not a Google map, drawn from the site's suburb file: four fills for none, bronze, silver and gold, dimmer for a suburb that cannot be played yet, with a key that says the same in words and a letter on each medal suburb wide enough to hold one, so colour is never alone. Pointing at, tapping or choosing a suburb (`explore-suburb`) shows its name, best score and what the next medal needs: "Ponsonby: best 4,120, silver. Gold needs 4,750." The map zooms with its own buttons and drags, is one Tab stop, and is labelled as a picture of the table. The table below is the way in for a keyboard or screen reader: every playable suburb with its medal and best score, filtered by "All", "Not found yet" or a medal, with a search box that matches names and aliases and ignores macrons. "How medals work" says that rounds on official maps count, solo or with others, and that Suburb Streak and community maps do not. While the file loads the numbers and the table's heading are already there; if the map's file fails, the page says so and offers "Try again".

- [ ] **Step 1: Write the failing tests:**

```ts
it.each([[2499, null], [2500, 'bronze'], [4000, 'silver'], [4750, 'gold']])('%i is %s', …);
it('turns every feature of the real file into a shape, all inside the picture, under 250 kB', …);
it('counts only playable suburbs in the total, and a medal in one that no longer is', …);
it('“orakei” finds Ōrākei and “newton” finds Auckland Central by its alias', …);
// and one per sentence of the behaviour
```

- [ ] **Step 2: Run `npm test -- explore`.** Expected: FAIL.
- [ ] **Step 3: Implement**, then check screenshots with no medals and with 60 at 1,280 px, 390 × 844 and 360 × 640.
- [ ] **Step 4: Run `npm run lint && npm test && npm run build`.** Expected: PASS, and the suburb file is fetched only on this page and the pool page.
- [ ] **Step 5: Commit** (`add the explore page`).

### Task 13: Phone layout, accessibility and polish

Runs alone, with everything else merged, and may change any client file.

**Files:**
- Modify: `e2e-server/helpers.ts`
- Create: `e2e-server/layout.spec.ts`, `src/ui/LoadFailed.tsx`, `scripts/deploy/is-older.sh`, `src/app/workflows.test.ts`
- Modify: whatever the checks below find wrong; `.github/workflows/deploy.yml`, `.github/workflows/ci.yml`; `package.json` (`@axe-core/playwright`)

**Interfaces:**
- Produces `withRankedQueue<T>(run: () => Promise<T>): Promise<T>` in `e2e-server/helpers.ts`, which holds a Postgres advisory lock through `admin` from `server-tests/helpers.ts` while it runs: tests run in parallel, and would otherwise be paired with each other.
- Produces `LoadFailed({ what, onRetry }: { what: string; onRetry: () => void })`: the alert with "Try again" that `/play`, `/streak`, `/leaderboards`, `/profile`, `/c/:slug`, `/maps`, `/friends`, `/ranked` and `/explore` share. The focus goes to the page's heading when the button it was on goes away.

- [ ] **Step 1: Write `e2e-server/layout.spec.ts`**, which visits every screen at 360 × 640 and 390 × 844 (tagged `@phone`) and again at 1,280 × 800:

```text
Screens: home, play, play?map=, daily, a challenge with results, streak, party, a lobby as host with 10 players, a solo round,
round result, summary with three new badges and medals, a streak answer and ending, a match round, its results and its end, ranked
idle, waiting, and its end, maps (each tab), new map, edit with 40 places, explore, friends, leaderboards, own and another's
profile, pool page, about, not found, and each of the offline and "needs the server" states.
On each: no sideways scrolling (scrollWidth <= innerWidth); every button, field and standalone link at least 44 px high and wholly
inside the screen or scrollable to; none covered by another (elementFromPoint at its centre is itself or its child); exactly one h1;
axe with the tags wcag2a, wcag2aa and wcag21aa finds nothing (Google's own elements are not there on sample views).
Keyboard, at 1,280: a solo game, a party duel, a map made and published, and a friend added and invited, without a pointer; the
focus is visible at every stop (an outline or shadow differs from the unfocused state) and never on the body after a screen changes.
Reduced motion: no transition longer than 10 ms on the health bar, the sign's arrow or the guess map.
```

- [ ] **Step 2: Run it** (`npm run stack:up`, then `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e:server -- layout --trace off`). Expected: FAIL; keep the list of what it finds for the report.
- [ ] **Step 3: Fix what it found, and these, each with a test:** the fourth player chip cut off in a match at 390 px; the enlarged guess map over the "has guessed" line in the duels on a wide screen; the header menu staying open when the focus leaves it; the nickname field marked invalid after a network failure; a malformed player id saying "didn’t load" instead of "No player at that address."; "150 checked places" worded as places with Street View; the settings region on narrow screens (`display: contents`) keeping its name in Chromium's accessibility tree; `PlayerList`'s indentation; whatever the controller added from Phase 3's close-out.
- [ ] **Step 4: Look at every screenshot** at the three sizes against the design's identity, and fix what is plainly broken or unlike the rest.
- [ ] **Step 5: Keep an older commit from replacing a newer one.** The build writes the commit to `dist/commit.txt`. In `deploy.yml`, a run started by CI checks out with full history, reads `commit.txt` from the live site (with a query that defeats the cache) and ends without deploying when `scripts/deploy/is-older.sh <commit to deploy> <live commit>` says it is an ancestor of the live one. An unreadable or unknown live commit deploys, and a run started by hand always does. `src/app/workflows.test.ts` runs the script on a throwaway repository: older is skipped; newer, the same, unrelated and unknown are not.
- [ ] **Step 6: Keep evidence of a failed CI browser run:** `ci.yml` uploads `test-results/` and `e2e/screenshots/` for 7 days when an end-to-end job fails.
- [ ] **Step 7: Run the whole gate:** `npm run lint && npm test && npm run build && npm run test:server && npm run test:e2e -- --trace off && npm run test:e2e:server -- --trace off`. Expected: PASS.
- [ ] **Step 8: Commit** (`make every screen work on small phones and from the keyboard`).

### Task 14: End-to-end tests and owner guide

**Files:**
- Create: `e2e-server/ranked.spec.ts`, `e2e-server/maps.spec.ts`, `e2e-server/friends.spec.ts`, `e2e-server/account.spec.ts`, `e2e-server/explore.spec.ts`
- Modify: `e2e-server/helpers.ts`, `README.md`

**Interfaces:**
- Consumes: the local stack and the conventions of the earlier specs (a fresh guest for each browser context, answers from the sample view's `data-target`, `expectSoon` for what a broadcast brings).

- [ ] **Step 1: Write the specs:**

```text
ranked:   A and B press Find a match; both are in the same duel within 5 s; A pins the answer and B far away until B is out; A sees
          Rating 1,016 (+16), B 984 (−16); the board lists both in order; Find another match puts A back in the queue.
          A second match: B leaves and is told first that it is a loss. A third: a Playwright route changes the panorama id that B's
          page is given to `down-1`, and both see No result and unchanged ratings. Looking, then closing the tab: a third player is
          not paired with it. The queue is one for the whole server, so every test that uses it runs inside withRankedQueue.
maps:     A makes a map, clicks a spot the sample lookup has nothing at (a latitude whose sixth decimal is 0) and is told so, adds five
          places, publishes, and gets Map maker; B finds it under Newest, likes it and plays five rounds on it; A sees Played by
          1 player. A starts a party on it and B joins. A deletes it while B has a game open, and B finishes that game.
friends:  A asks B by nickname in lower case; B sees the count, accepts; A, in a lobby, invites B; B sees the notice within 2 s
          on another page and joins with it. C, declined, still sees the request as waiting.
account:  with the stack as it is there is no Google button. With /auth/v1/settings answered by the test as google: true, the button
          shows, and pressing it says it isn't switched on (the real server answers manual_linking_disabled). Opening the site with
          ?error=access_denied and a note of leaving shows the profile, a clean address and the same nickname as before.
explore:  a perfect round in a known suburb turns it gold on the map and in the table.
keys:     in a solo game, Walk on twice, Z once, C, Walk on, C: data-step shows each place.
```

- [ ] **Step 2: Run `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e:server -- --trace off`.** Expected: PASS at both sizes. When a spec fails because the product is wrong, fix the product at its root, pin it with a unit or server test, and list it in the report. Make `chooseSetting` wait until the lobby is no longer busy.
- [ ] **Step 3: Update `README.md`:**
  - what Phase 4 adds, in the server's list; ranked duels (ratings, divisions, seasons, leaving, voided matches), community maps (who can make them, the limits, and the one database command that takes one down: set `removed_at` for its slug), explorer medals, friends; correct the Last One Standing and Suburb Survival summaries and send the live checklist back to the lobby between modes
  - the keys in a round: Space or Enter, R, N, Z, C
  - **Let players keep their progress with Google** (optional; the site works without it): the steps under "For the owner" in this plan, with the exact addresses; what the site shows before and after
  - when the server is full: what stops (new games, maps and places; the site says so and solo games on official maps stay in the browser), and where the dashboard shows the database's size
  - that a deploy skips a commit older than the live one
  - the live checklist for Phase 4: a ranked match between two devices moves both ratings; Z and C in real Street View, also after walking with the mouse; making a map: a click on a road is accepted and one in the harbour refused, See the street shows the right place, and the map plays; the crosshair shows on the real guess map from the keyboard; a friend's invitation arrives; Explore shows medals from games already played; and, once Google is set up, keeping progress, opening it in a second browser, and being offered a switch for an account already in use
- [ ] **Step 4: Run the whole gate:** `npm run lint && npm test && npm run build && npm run test:server && npm run test:e2e -- --trace off && npm run test:e2e:server -- --trace off`. Expected: PASS.
- [ ] **Step 5: Commit** (`add phase 4 end-to-end tests and update the guide`).

## For the owner

Only the owner can do these. None costs money, and the site works without the first.

1. **Google sign-in (optional).** In the Google Cloud console: set up the OAuth consent screen (External; only the basic email and profile scopes, which need no review by Google) and press **Publish app**, or only listed test users can sign in. Create an OAuth client of type **Web application** with the authorised JavaScript origin `https://technologictec.github.io` and the authorised redirect URI `https://dxankznwlqezzfgdrrot.supabase.co/auth/v1/callback`. In the Supabase dashboard under **Authentication**: set the Site URL and a redirect URL to `https://technologictec.github.io/pinpoint-akl/`, turn on the **Google** provider with the client's id and secret, and turn on **manual linking**. The button appears by itself. The secret goes only into the Supabase dashboard, never into chat or the repository. Google's consent page will name the `supabase.co` address; changing that needs a paid custom domain.
2. **Decide whether to offer it at all:** the server then holds the email addresses of the players who use it. The About page says so.
3. **Look at `/maps` now and then.** Names are filtered but nobody reviews maps. To take one down, ask the controller for the one-line database command in the README; there is no report button.
4. **Play the Phase 4 live checklist** after the release.

## Deferred findings: where each one went

**Found already fixed in the code:** deploy runs only after CI passes; "Change map" keeps the solo game's settings; "Leave game" on the solo and streak result screens; the second tab of a timed game no longer starts the next round; the streak's tab title; one shared time-limit formatter exists, though `/play` does not use it yet (Task 7); a late `startGame` no longer navigates.

**In a task:** starting games has no limit, and unfinished games are never purged (2); map list not fetched again on connecting to online, 60 s and 1 min, movement options written out more than once, a host's setting change lost while another is saving (7); badges over the score sign, new-badges markup copied (8); missing threshold test, stale `server_now`, a guess scored against a swapped location (4); reaction payload and presence policy tests (5); no crosshair (6); generic start and team refusals, mode rules left out (1); dead-street report never retried, lingering "pin your best guess", live regions born full, health bar from too high, told twice, focus lost when the frame is rebuilt, no test for elimination after the map mounted (9); Start without a pending state (10); old nickname after a replaced session (11); focus after "Try again", menu left open, nickname field marked invalid, malformed player id, load-with-retry written repeatedly, settings region, clipped chip, covered countdown line, older commit deployed over a newer one, no screenshots kept from a failed CI run (13); README wording and checklist order, `chooseSetting` (14).

**Settled by Phase 3's own fix wave, checked by the controller before Round 1:** a guess behind a reaction, an unconfirmed pin at the deadline, leaving during a match, a match nobody played, the guest purge and party play, the deciding round's results screen, the two flaky tests.

**Still deferred, with the reason:**
- *A guest per visit can wear a map down, or keep making data.* Slowed by Supabase's limit on anonymous sign-ins and stopped by `server_full`; a CAPTCHA would put a step before the first game.
- *A daily whose three swaps are used up stops at a dead panorama.* Rare with 19,517 checked places; a further swap would let players dodge streets.
- *A pin placed but not sent is lost on reload; the first guesser's name can be wrong after a reload in Team Duel; no verdict, outline or tie wording after reloading a finished streak.* Seconds of lost detail on a rare reload.
- *`challenge_results` returns everyone; outlines simplified to 30 m; a streak ends on a right answer when its map falls under 150; a bad location cannot be swapped on an official map under 150; `list_maps` failing says boards open later.* Fine at this site's size and with the pool full.
- *A purge that deletes two members of one lobby can deadlock.* Postgres ends one, and the next night's run finishes the job.
- *A fetch asked for during a fetch is dropped, and each state restarts the 2 s re-tick.* The 5 s poll covers both.
- *A departed player's guess still counts for their team; the "farthest pin" label on several players who made no guess.* Accepted as rules in Phase 3.
- *Blocked words match across spaces.* As specified; the player picks another name.
- *Page titles for challenges fixed per route; remembered provider failure starts the next round's clock; key-press and double-start edge cases on the sample map; the unselected map card's outline.* Cosmetic, or only on the sample views.
- *Pool page: a lookup that never settles, two runs at once, `admin_recheck` input, locations saved before suburbs, candidates known by file position.* Owner only, and harmless on a full pool.
- *Seed and road data edge cases (one-way denials, hospital and wharf seeds).* Dead places are swapped during play.
- *Code and test structure: duplicated pin paths and helper code, pages importing from each other, default exports, looser Node types, e2e files outside the type check, tests that depend on midnight, a 500 ms margin or jsdom, `gridPoints`, `stack:down` hiding a failed stop, the unproven Realtime wait.* No effect on players.
- *Classic `google.maps.Marker` is deprecated.* No removal date, and its replacement needs a Map ID.

## Rulings made while planning

- **A ranked match is a hidden two-seat lobby** that is never open, so the Phase 3 engine, screen, reload and clean-up serve it unchanged.
- **Pairing happens when somebody asks,** not on a timer: the waiting page asks every 3 s anyway, and the free plan has no always-on server.
- **Ratings widen by 20 points a second and open to anyone after a minute.** With few players a long wait is worse than an uneven match.
- **Leaving is a loss; two people who both vanish lose nothing.** The second cannot be told from a server or network fault.
- **Only two "Street View is down" voids a day.** The spec voids on any report, which would let every losing player escape; from the third, reporting counts as leaving.
- **The same two players meet at most five times a day,** so a second browser cannot be farmed for rating.
- **The season board shows current ratings and resets nothing.** The spec asks for a list, not for a rating reset.
- **Medals count solo, daily, challenge, party and ranked rounds on official maps,** and are filled in from games already played.
- **Community maps give XP but no medals, score badges, streak record or leaderboard.** Their maker knows every answer.
- **A place is where the maker clicked, not where Google's panorama is.** Google's terms give no right to keep its positions; the 25 m check keeps the two close.
- **The server cannot check that a panorama belongs to its place.** It has no way to ask Google; a false one spoils only its own map, where nothing competitive counts.
- **Published maps are locked while published,** so a map never changes in the middle of its being chosen.
- **"Plays" counts different players who finished a game,** so that nobody can push their map up the list alone. "Newest" is added to the spec's two orders, or a new map would never be seen.
- **Small maps repeat a place rather than stop** when a dead panorama leaves nothing else.
- **Invitations use a private topic for each player, opened only by players who have a friend,** to stay inside 200 connections. Nobody sees whether a friend is online.
- **A declined request stays silently declined,** which is also the only block the site needs.
- **Google is one button, "Keep my progress".** It links; if that Google account is already in use here it offers to switch. A separate "Sign in" would hand a guest an empty account by mistake.
- **The button finds out by itself whether Google is set up,** so the owner changes nothing in the repository.
- **Limits answer before the database is full** (420 of 500 MB), because a full free project turns read-only for everybody.
- **`/explore` draws its own map.** It needs no Google imagery, and it costs nothing to open.
- **C marks a spot and the next C returns to it and lifts the mark; Z steps back.** Two keys are enough, and both have buttons for phones.
- **`/friends` is added to the spec's list of pages.** The spec names the feature but no address for it.
