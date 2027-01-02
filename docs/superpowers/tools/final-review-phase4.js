export const meta = {
  name: 'final-review',
  description: 'Whole-project review in three lenses, each finding adversarially verified, then one fix wave and one scoped re-review',
  phases: [
    { title: 'Review', detail: 'three reviewers, one lens each, reading the whole project' },
    { title: 'Verify', detail: 'one sceptic per lens tries to refute each finding' },
    { title: 'Fix', detail: 'one fixer takes every confirmed finding' },
    { title: 'Re-review', detail: 'one scoped check of the fix diff' },
  ],
}

const A = args
const REPO = A.repo
const SPEC = REPO + '/docs/superpowers/specs/2027-01-01-pinpoint-akl-design.md'
const PLAN = REPO + '/docs/superpowers/plans/2027-01-03-phase-4-competitive-and-creation.md'
const PLAN2 = REPO + '/docs/superpowers/plans/2027-01-01-phase-2-accounts-shared-play.md'
const PLAN3 = REPO + '/docs/superpowers/plans/2027-01-02-phase-3-live-multiplayer.md'

const FINDING = {
  type: 'object',
  properties: {
    severity: { type: 'string', enum: ['Critical', 'Important', 'Minor'] },
    title: { type: 'string', description: 'One line naming the defect' },
    location: { type: 'string', description: 'file:line' },
    detail: { type: 'string', description: 'What is wrong, how it shows up for a player or the owner, and how to fix it. Under 80 words.' },
    fixBeforeRelease: { type: 'boolean', description: 'For a Minor finding: true when it is cheap and worth fixing before this phase is released' },
  },
  required: ['severity', 'title', 'location', 'detail', 'fixBeforeRelease'],
}
const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: FINDING },
    triage: {
      type: 'array',
      description: 'Only for the lens that is asked to triage the deferred minors; otherwise empty',
      items: {
        type: 'object',
        properties: {
          item: { type: 'string', description: 'The deferred minor, shortened to one line' },
          decision: { type: 'string', enum: ['fix-now', 'defer', 'obsolete'] },
          reason: { type: 'string', description: 'Under 25 words' },
        },
        required: ['item', 'decision', 'reason'],
      },
    },
    summary: { type: 'string', description: 'Two or three sentences: overall state through this lens' },
  },
  required: ['findings', 'triage', 'summary'],
}
const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: 'Number of the finding in the list you were given' },
          verdict: { type: 'string', enum: ['confirmed', 'refuted', 'unverified'] },
          severity: { type: 'string', enum: ['Critical', 'Important', 'Minor'], description: 'Your own judgement of the severity if confirmed' },
          note: { type: 'string', description: 'Your evidence, under 50 words' },
        },
        required: ['index', 'verdict', 'severity', 'note'],
      },
    },
  },
  required: ['verdicts'],
}
const FIX_SCHEMA = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['DONE', 'DONE_WITH_CONCERNS', 'BLOCKED'] },
    baseSha: { type: 'string' },
    headSha: { type: 'string' },
    commits: { type: 'array', items: { type: 'string' } },
    testSummary: { type: 'string' },
    perFinding: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          outcome: { type: 'string', enum: ['fixed', 'contested', 'not-fixed'] },
          note: { type: 'string', description: 'Under 30 words' },
        },
        required: ['index', 'outcome', 'note'],
      },
    },
    concerns: { type: 'array', items: { type: 'string' } },
  },
  required: ['status', 'baseSha', 'headSha', 'commits', 'testSummary', 'perFinding', 'concerns'],
}
const REREVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          addressed: { type: 'boolean' },
          evidence: { type: 'string', description: 'file:line, under 40 words' },
        },
        required: ['index', 'addressed', 'evidence'],
      },
    },
    newBreakage: { type: 'array', items: FINDING },
  },
  required: ['verdicts', 'newBreakage'],
}

const STACK = 'A local Supabase stack (the real Postgres, Auth, PostgREST and Realtime under Docker) is already running for this repository; its addresses are in ' + REPO + '/.env.stack (API_URL, DB_URL, ANON_KEY). It is shared by every reviewer at once, so: never run `npm run test:server`, `npm run test:e2e:server`, `npm run stack:up`, `supabase db reset` or anything else that resets or truncates it; never stop it. You may connect with psql or the pg module to read, and to try things inside a transaction that you roll back, or as throwaway users you create (see server-tests/helpers.ts for how tests act as a player).'

const COMMON = [
  'The project: Pinpoint AKL (working title), an original street-view guessing game set only in Auckland, New Zealand. It is a static Vite + React + TypeScript site on GitHub Pages with a Supabase Postgres server. Phases 1 to 3 are live and in use: solo games, guest accounts, saved games, leaderboards, a daily challenge, challenge links, Suburb Streak, profiles, an owner-only location pool page, and party play in five live modes (Live Classic, Duel, Team Duel, Last One Standing, Suburb Survival). Phase 4, under review now, adds ranked duels (a queue, Elo ratings, divisions, a monthly season board), player-made community maps (a map maker, publishing, likes, playable in every mode), explorer medals for each suburb, friends and party invitations, an optional "Keep my progress" Google sign-in link, keys and buttons that mark a spot and step back during a round, a pass over phone layout, keyboard use and screen readers, limits on starting games, and a guard that stops new data before the database is full. A ranked match is the Phase 3 Duel in a hidden two-seat lobby that the queue makes, so the match engine and match screen are reused. Community maps are more rows in app.maps with their own places in app.locations. The live design is still "notify, then fetch": a lobby change broadcasts only {version} on the private topic lobby:<lobby uuid> and clients fetch get_lobby_state; Phase 4 adds one private topic per player, player:<player uuid>, whose events `inbox` and `ranked` carry the payload {} and mean only "look again". Game rules live in Postgres functions in a private `app` schema reached only through RPC wrappers in `public`. Street View and maps come from the Google Maps JavaScript API when a key is configured and from mock providers otherwise (all automated tests use the mocks). The Phase 2 and Phase 3 migrations (supabase/migrations/20270101*.sql and 20270102*.sql) ARE applied to the hosted project, which holds real data, and must never be edited; the five Phase 4 migrations (supabase/migrations/20270103*.sql) have only ever run on the local stack, so they can still be edited in place.',
  '',
  'The repository is at ' + REPO + ' on branch phase-4 (not main). This is the whole-project review before the phase is released: every task was already reviewed on its own, so look for what per-task reviews cannot see: problems between parts, and problems in the whole.',
  '',
  'Authorities: the design spec at ' + SPEC + ' (binding; "Ranked duels", "Map maker", "Friends", "Explorer medals", "Accounts", "Keys during a round", "Traffic assumption" and "Platform rules" cover this phase) and the plan at ' + PLAN + ' (its "Global Constraints", "Review Focus", "Rules (server)", "RPC contract", "Deferred findings: where each one went" and "Rulings made while planning" sections). Rulings in the plan override the spec where they differ, and what the plan lists as still deferred, with its reason, is not a finding. The "Global Constraints" of the Phase 2 plan at ' + PLAN2 + ' and of the Phase 3 plan at ' + PLAN3 + ' still bind.',
  '',
  STACK,
  '',
  'Ground rules:',
  '- Your review is read-only on ' + REPO + ': do not change the working tree, the index or any branch there. To experiment, copy what you need to a scratch directory under ' + A.scratch + ' and work there.',
  '- Do not read package-lock.json, data/geo/suburbs.geojson, public/data/candidates.json or the long generated list in src/data/seedLocations.ts beyond their first lines; they are data.',
  '- Do not dispatch subagents.',
  '- Report only defects you can point at with file:line and explain concretely. No style preferences, no speculative "could be cleaner". Severity: Critical = data loss, security hole, cheating made easy, or the game unplayable; Important = wrong or fragile behaviour a player or the owner would hit, a broken spec rule, or a maintainability trap; Minor = everything else worth writing down.',
  '- Calibrate: this code has been reviewed once, task by task. A short list of real defects is the right outcome; an empty list is acceptable if that is the truth.',
].join('\n')

const LENSES = [
  {
    key: 'server',
    title: 'Server rules, security and data integrity',
    ask: [
      'Read the five Phase 4 migrations under supabase/migrations in order (20270103000100_limits.sql, 20270103000200_explorer.sql, 20270103000300_community_maps.sql, 20270103000400_ranked.sql, 20270103000500_friends.sql) against the Phase 2 and Phase 3 functions they replace or call. For every `create or replace` of an existing function, find its latest earlier definition (search every migration, earlier Phase 4 files included, as several functions have been replaced more than once) and diff the two: no earlier rule, check, lock or grant may be lost. Then read the server tests where you need them (server-tests/limits, explorer, communityMaps, ranked, friends, and the earlier files for the rules that must still hold).',
      'Think like a player who wants a rating, medals or a place on a list they did not earn; who wants to dodge a ranked loss; who wants to read or change another player\'s drafts, friends or invitations; who wants to listen on another player\'s `player:<id>` topic; or who runs a script to fill the database. Think also like an operator who will apply these five migrations to a hosted Supabase project that already holds the Phase 2 and Phase 3 schema and real data (where `postgres` is not a superuser, default privileges grant execute on new functions to anon and authenticated, and Realtime authorises a private channel by running the policies on realtime.messages as the subscribing user).',
      'Look for:',
      '- Races: two players enqueue at the same instant, or one player does so from two tabs; enqueue while joining or creating a party; a cancel against a pairing; both players leaving at once; a leave, a "Street View is down" report or a guess against the deciding round; a rating applied twice, to one side only, or not at all; two likes at once; publish while a place is being added or removed, and two places added at the same spot or at the 500th; a delete while a game, challenge or match starts on the map; two requests that cross, an acceptance against a removal, two invitations at once; the back-fill of medals on a large table while games are being scored.',
      '- Lock order: every path against the plan\'s order (the ranked queue\'s advisory lock, then app.lock_moves with players in id order, then lobby, match, game, map, then profiles in id order), including the paths that reach app.settle_match, app.close_match and app.end_match from a guess, a tick, a leave, a report and a clean-up job.',
      '- Ranked rules against the plan: the gap and how it widens, the 15-second drop-out, five pairings a day, the Elo sum and its floor of 100, divisions, the season month in Pacific/Auckland, leaving as a loss, a match nobody plays, the two voids a day and the third that counts as leaving, a winner who leaves during the last results screen; any way to get a ranked lobby opened, joined, changed, rematched or its host moved; two accounts that feed each other rating.',
      '- Limits that another path dodges: 300 game starts a day across every solo mode, challenges included; server_full on every function that starts or adds something; maps, places, friend requests, invitations and friends; delete-and-recreate as a way round a limit.',
      '- Community maps: games there earning what they must not (medals, perfect_round, big_game, streak_10, best_streak, a leaderboard place) in solo, challenge, streak, party or after a rename, unpublish or delete; a draft or removed map that can be read, played, liked or listed; one\'s own likes; name and description rules; places outside Auckland, too close together or with an odd panorama ID; the bounds and scale of a small map; what happens to open games, challenges and matches when the map changes; a stale place on a five-place map.',
      '- Medals: recorded once, for the right suburb, only from official maps and scored rounds, and never lowered; the back-fill agreeing with what the scoring functions write.',
      '- Privacy: any result, error code or timing that tells a player about another\'s drafts, friends, declined request, invitations, email address or sign-in; fields meant for the caller alone (is_guest, friends, friend_requests) sent about others; the policies on realtime.messages letting a player subscribe to another\'s topic, or broadcast from a client at all; a broadcast that carries anything but {}.',
      '- Google: anything stored that Google returned, other than panorama IDs (a place is the maker\'s own click).',
      '- Applying to the hosted project: a statement that assumes an empty table, that needs a superuser, that takes a long lock or may time out on real data, or that fails if a cron job or row is already there; cron jobs (check-room, purge-old-games, purge-maps and the earlier ones) removing what they should not, above all an unfinished daily or challenge game, a linked account or a map in use, or failing because a foreign key still points at the row; search_path and schema-qualification slips; grants by full signature (anon must gain nothing, internal helpers are granted to nobody, no table is granted); SQL that will be slow or grow without bound (browse_maps, ranked_status every 3 seconds for each waiting player, get_inbox, indexes on foreign keys); anything a later migration could not put right without losing data.',
      'Confirm suspicions by running SQL against the local stack within the rules above. The ranked queue is one for the whole stack and other reviewers use it too: prefer transactions that you roll back, and take your players out of the queue when you finish.',
      'You are also the one who triages the deferred minor findings from the per-task reviews: read ' + A.minorsFile + ' and, for each line, check the current code and decide fix-now (real, cheap, worth doing before release), defer (real but fine to leave for a later phase) or obsolete (no longer true). Put those decisions in triage. Do not repeat them as findings unless one is actually Important.',
    ].join('\n'),
  },
  {
    key: 'client',
    title: 'Client integration, robustness and platform rules',
    ask: [
      'Read the non-test client source added or changed in this phase: the types in src/lib; src/online (client.ts, supabaseApi.ts, partyApi.ts, realtime.ts, account.tsx, accountApi.ts, googleReturn.ts, InboxProvider.tsx, InboxNotice.tsx, OnlineProvider.tsx); src/api; src/app (routes, layout) and src/main.tsx; src/map; src/pano; src/game; src/party; src/features (ranked, maps, friends, explore, profile, about, and the changes to play, challenge, streak and party); then tests where you need them, plus e2e-server/*.spec.ts, e2e-server/helpers.ts, .github/workflows and README.md. Use `git -C ' + REPO + ' diff main...HEAD --stat -- src` to see what the phase touched.',
      'Check, in particular:',
      '- Contract: every Phase 4 RPC name, argument name and result field the client uses against the SQL that defines it (supabase/migrations/20270103*.sql) and the plan\'s "RPC contract", and the new fields of the earlier shapes (map, lobby, match, summary, profile). A field the client reads that the server never sends, a null it does not expect, or an error code one side raises that the other does not handle, is a finding.',
      '- The player channel: one `player:<id>` channel for each player however many parts of the site listen, opened only when it is needed (a player with a friend, or one who is queueing), surviving a token refresh and a dropped connection, moved when the session is replaced, and closed when nobody needs it; the lobby channel still behaves as it did in Phase 3.',
      '- Ranked: the waiting page asks every 3 seconds while queued and stops when the player cancels, leaves the page or is matched; it opens the match once, whether a broadcast or an answer brings it, also after a reload; a failed or late answer neither strands the player nor puts them back in the queue. The match says that leaving is a loss before it happens, and explains a void, the opponent leaving and the rating change; "Find another match" works; nothing offers a rematch or a lobby that a ranked match does not have.',
      '- Map editor: one map object for the life of the page, and at most one panorama, made only when the player asks for it; the place saved is the player\'s click, never the position Google returns; panorama IDs are never shown or logged; overlapping adds and removes, a lookup that answers after the page has gone, a map published or deleted in another tab.',
      '- Google link: the button is absent when Google is not set up or the question fails; a cancelled, already-linked or failed return leaves the guest and their progress intact, says what happened and cleans the address; switching to another account happens only by the player\'s explicit choice; no token, code or email address is logged or put in an address; the return is handled before the hash router starts and works under the GitHub Pages base path; only src/online/client.ts imports @supabase/supabase-js.',
      '- Mark and step-back: they go through the street view provider seam (src/pano), never through a second panorama; the trail starts afresh each round and after a swapped location; the keys do nothing while typing, outside the guessing phase or when movement is not allowed; they behave the same in solo, streak and live matches.',
      '- Google billing rule: exactly one panorama object, one guess map and one result map for the life of a game or match screen, across rounds, phases and modes, created only on a screen reached by a person\'s click; /explore and /maps make no Google map. Nothing Google returns is stored, sent or logged except panorama IDs; panorama IDs are never committed.',
      '- An older server: `main` deploys before the migrations are applied. Against a server with only the Phase 2 and Phase 3 functions, every earlier page must work as before, each new field that is missing must hide its feature, each Phase 4 page must say plainly that it is not available yet, and nothing outside a Phase 4 page may call a Phase 4 function unless the profile has the new fields.',
      '- Earlier phases: the shared files this phase changed still serve solo games, the daily, challenges, Suburb Streak, parties in all five modes and the pool page exactly as before.',
      '- Bundle: in a scratch copy, `npm run build` gives no warning (the main script is near Vite\'s 500 kB limit); pages are loaded lazily through the page() helper in src/app/routes.tsx, and a page that fails to load says so.',
      '- Originality: search the product (src, index.html, README.md, e2e, e2e-server, scripts, workflows) for the name of any other game or wording lifted from one; the mode, division and medal names must be the plan\'s own. Files under docs are project records and outside this check.',
      '- README accuracy: every command, path, page address and quoted label exists; the owner\'s Google steps match the plan\'s "For the owner" and what the code expects (addresses, redirect, manual linking, nothing secret in the repository or chat); nothing would mislead the owner.',
      'You may run focused commands to confirm a suspicion (npm test -- <file>, a small script) in a scratch copy.',
    ].join('\n'),
  },
  {
    key: 'experience',
    title: 'Experience on the real client and server: usability, accessibility, responsive behaviour',
    ask: [
      'Verify by doing, against the local stack. In a scratch copy of the repository, build with VITE_MAPS_PROVIDER=mock VITE_BACKEND=supabase VITE_SUPABASE_URL=<API_URL from .env.stack> VITE_SUPABASE_PUBLISHABLE_KEY=<ANON_KEY from .env.stack>, serve it with npx vite preview on a free port, and drive it with the Playwright already installed on this machine (require(\'playwright\') works from any directory; chromium.launch() needs no options; do not install browsers). Stop the server you started when you finish. The stack already holds seeded locations (mock panorama IDs of the form mock-<lat>,<lng>, which give away the answer for testing) and the suburbs; if a map you need has none, say so rather than reseeding. e2e-server/helpers.ts and the specs beside it show how the existing tests drive the pages, several players at once included. The ranked queue is one for the whole stack: run your ranked matches through withRankedQueue in e2e-server/helpers.ts, or hold the same advisory lock, so that you are not paired with another reviewer\'s player.',
      'Use several browser contexts at once (each is its own fresh guest), at 1440 x 900, at 390 x 844 (touch) and at 360 x 640, and do all of this:',
      '- Maps: make a map; click a spot where the mock provider\'s lookup finds nothing and one where it finds a place; add five or more places, remove one, try two places too close together; try to publish with too few; publish. As another player find it on /maps, like it and play it solo, in a challenge and in a party. Take it off the list, change it, delete it while somebody is playing it.',
      '- Ranked: queue two players and play the duel to a rating change; find another match and leave it part-way; in a third, report Street View down (a page.route that changes the panorama ID one player is given to down-1 brings this about); cancel a search; close a tab while searching; reload during a match; look at the season board.',
      '- Friends: add a friend by nickname in another case; accept one request and decline another; remove a friend; invite a friend to a party and follow the invitation from another page; let an invitation go out of date by closing the party.',
      '- Explore: earn a medal with a good round, see it in the summary and find it on /explore, on the map and in the table, and on the profile.',
      '- In a round, solo and live: use the mark and step-back keys (C and Z) and their buttons, along with the earlier keys.',
      '- Google: the stack has no Google provider, so confirm that the button is absent; then answer /auth/v1/settings with Google turned on and look at the button, and open the site with the error returns in the address.',
      '- Failures: do not stop the shared server; intercept its requests (page.route) so that they fail, hang or answer server_full and rate_limited, and open every Phase 4 page (/ranked, /maps, /maps/new, /maps/:id/edit, /explore, /friends, /profile) and the start of a game that way. A solo game on an official map must still play.',
      '- Keyboard only: finish each feature above once without a pointer, and reach each page from the site\'s own links.',
      'Look for: flows that dead-end or leave a player waiting with nothing said; a player who cannot tell why their rating did or did not change, why a place was refused, why a map cannot be changed or published, or what an invitation or a pending request is doing; rules that are never explained (leaving is a loss, what community maps do not earn, how medals are won); wording that is not plain, is inconsistent between pages, or is not NZ English; controls that cannot be reached or operated by keyboard; focus lost or left somewhere useless after a screen, list or dialog changes; missing accessible names and announcements (a match found, a place added or refused, a request or invitation arriving, the rating change, a mark set; check the accessibility tree); text and control contrast below WCAG AA for the token pairs actually used (src/ui/theme.css), division and medal colours included, and meaning carried by colour alone; touch targets under 44 px; content clipped, covered or scrolling sideways at the three sizes, especially the editor with many places, the suburb map and table, the season board, the header with its request count, the summary with medals and badges, and long nicknames and map names; states with no feedback (loading, busy, empty, error); anything that looks unfinished beside the earlier pages.',
      'Take screenshots of anything you report and put their paths in the finding detail.',
    ].join('\n'),
  },
]

function reviewPrompt(lens) {
  return COMMON + '\n\n## Your lens: ' + lens.title + '\n\n' + lens.ask + '\n\nReturn the structured result: findings (each with severity, a one-line title, file:line, a concrete detail, and fixBeforeRelease), triage (empty unless your lens was asked to triage) and a short summary.'
}
function listFindings(fs) {
  return fs.map((f, i) => (i + 1) + '. [' + f.severity + '] ' + f.title + ' (' + f.location + ')\n   ' + f.detail).join('\n')
}
function verifyPrompt(lens, findings) {
  return COMMON + '\n\n## Your role: sceptic for the lens "' + lens.title + '"\n\nA reviewer produced the findings below. Try to REFUTE each one. Read the code at the stated location yourself; where behaviour is claimed, reproduce it (a focused test or script in a scratch copy, or the running app on the mock provider with the installed Playwright: build with VITE_MAPS_PROVIDER=mock, npx vite preview on a free port, and stop the server afterwards). Mark a finding confirmed only when your own evidence shows the defect is real; refuted when your evidence shows it is not; unverified when you could not settle it. Give your own severity for confirmed findings: do not inherit the reviewer\'s.\n\n## Findings\n\n' + listFindings(findings) + '\n\nReturn one verdict per finding, by its number.'
}

phase('Review')
const reviewed = await pipeline(
  LENSES,
  lens => agent(reviewPrompt(lens), { schema: REVIEW_SCHEMA, phase: 'Review', label: 'review: ' + lens.key, model: A.reviewModel, effort: 'high' }),
  (res, lens) => {
    if (!res) return { lens: lens.key, died: true, findings: [], verdicts: [], triage: [], summary: '' }
    if (!res.findings.length) return { lens: lens.key, findings: [], verdicts: [], triage: res.triage, summary: res.summary }
    return agent(verifyPrompt(lens, res.findings), { schema: VERIFY_SCHEMA, phase: 'Verify', label: 'verify: ' + lens.key, model: A.reviewModel, effort: 'high' })
      .then(v => ({ lens: lens.key, findings: res.findings, verdicts: v ? v.verdicts : [], verifierDied: !v, triage: res.triage, summary: res.summary }))
  }
)

// Barrier: the fix wave needs every lens's confirmed findings together.
const all = []
for (const r of reviewed.filter(Boolean)) {
  r.findings.forEach((f, i) => {
    const v = r.verdicts.find(x => x.index === i + 1)
    const verdict = v ? v.verdict : 'unverified'
    const severity = v && v.verdict === 'confirmed' ? v.severity : f.severity
    all.push({ lens: r.lens, severity, title: f.title, location: f.location, detail: f.detail, fixBeforeRelease: f.fixBeforeRelease, verdict, note: v ? v.note : '' })
  })
}
const triage = reviewed.filter(Boolean).flatMap(r => r.triage || [])
const seen = new Set()
const toFix = []
for (const f of all) {
  if (f.verdict !== 'confirmed') continue
  if (f.severity === 'Minor' && !f.fixBeforeRelease) continue
  const key = f.location.split(':')[0] + '|' + f.title.toLowerCase().slice(0, 40)
  if (seen.has(key)) continue
  seen.add(key)
  toFix.push(f)
}
for (const t of triage) {
  if (t.decision === 'fix-now') toFix.push({ lens: 'triage', severity: 'Minor', title: t.item, location: '(see the item text)', detail: 'Deferred minor from a per-task review, judged worth fixing now: ' + t.reason, verdict: 'confirmed' })
}
// Controller rulings (args.rulings: [{ title, location, detail }]) go to the fixer whether or not a reviewer raised them.
for (const r of (A.rulings || [])) {
  toFix.push({ lens: 'ruling', severity: 'Important', title: 'Controller ruling: ' + r.title, location: r.location, detail: r.detail, verdict: 'confirmed' })
}
log('Findings: ' + all.length + ' raised, ' + all.filter(f => f.verdict === 'confirmed').length + ' confirmed, ' + toFix.length + ' to fix (including ' + triage.filter(t => t.decision === 'fix-now').length + ' triaged minors)')

let fix = null
let rereview = null
if (toFix.length) {
  phase('Fix')
  fix = await agent([
    'You are the single fixer for the whole-project review of Pinpoint AKL, an original street-view guessing game set in Auckland (a static Vite + React + TypeScript site with a Supabase Postgres server). Three reviewers read the whole project; every finding below was then confirmed by an independent sceptic, or is a deferred minor from an earlier review that was judged worth fixing now.',
    '',
    'Work from: ' + A.fixDir + ' (a git worktree on its own branch with dependencies installed). Authorities: the design spec at ' + SPEC + ' and the "Global Constraints", "Rules (server)", "RPC contract" and "Rulings made while planning" sections of ' + PLAN + ' (the "Global Constraints" of the Phase 2 plan at ' + PLAN2 + ' and of the Phase 3 plan at ' + PLAN3 + ' still bind). Read the spec sections a finding cites before you fix it.',
    '',
    '## Findings to fix (every one)',
    '',
    listFindings(toFix),
    '',
    '## Your job',
    '',
    '1. Record BASE: git rev-parse HEAD before changing anything.',
    '2. Fix each finding at its root, test-first wherever behaviour changes (a failing test, then the fix). Keep each change as small as the finding needs; do not refactor beyond it.',
    '3. If you are convinced a finding is wrong, leave the code alone and mark it contested with your reason. Do not silently skip anything.',
    '4. Rules that must keep holding: the plan\'s "Global Constraints" (server layout, grants by signature, lock order, errors through app.fail, no identity, score, rating or answer from the client, client code that works against a server without the Phase 4 functions); exactly one panorama, one guess map and one result map mounted for the life of a game or match screen, and in the map editor one map and at most one panorama, made only when the player asks for it; nothing Google returns stored or logged except panorama IDs, and those never logged, committed or shown; only src/online/client.ts imports @supabase/supabase-js; the build free of warnings, with pages loaded lazily; colours only from the tokens in src/ui/theme.css; every control keyboard-operable with a visible focus ring and at least 44 px high; original wording only, in NZ English. Realtime payloads never carry game state ({version} on lobby topics, {} on player topics), and a snapshot never shows a pin or the answer before its round resolves. The Phase 2 and Phase 3 migrations (supabase/migrations/20270101*.sql and 20270102*.sql) are live on the hosted project: never edit them; to change a function they define, `create or replace` it with the same signature in a Phase 4 migration, starting from its latest definition. The five Phase 4 migrations (20270103*.sql) have never been applied to the hosted project, so fix a defect in one in place in the migration that defines it, and keep every later `create or replace` of the same function consistent; they will meet existing rows, so nothing in them may assume an empty table. Do not change the RPC contract unless a finding requires it; if you do, change server, client, tests and the plan\'s contract table together and say so in concerns.',
    '5. You are the only one using the local Supabase stack now. Run the full gate once at the end: npm run lint && npm test && npm run build && npm run stack:up && npm run test:server, then PW_CHROMIUM_PATH=' + A.chromium + ' npm run test:e2e -- --trace off and PW_CHROMIUM_PATH=' + A.chromium + ' npm run test:e2e:server -- --trace off. All must pass with pristine output. Stop any web server you start; leave the stack running.',
    '6. Commit on the current branch in a few logical commits (subject: fix: <what>), with the attribution trailer lines your harness specifies. Do not push. Do not switch branches.',
    '',
    'Do not dispatch subagents.',
    '',
    'Return the structured result: status, baseSha, headSha, commits, testSummary, one perFinding entry per finding number (fixed, contested or not-fixed, with a short note), and concerns.',
  ].join('\n'), { schema: FIX_SCHEMA, phase: 'Fix', label: 'fix wave', model: A.fixModel, effort: 'high' })

  if (fix && fix.status !== 'BLOCKED' && fix.headSha && fix.headSha !== fix.baseSha) {
    phase('Re-review')
    rereview = await agent([
      'You are re-reviewing the single fix wave of a whole-project review (Pinpoint AKL, a static Vite + React + TypeScript site with a Supabase Postgres server). Your job is to verdict each finding and inspect the fix diff, nothing else.',
      '',
      'The repository worktree is ' + A.fixDir + '. Fix base: ' + fix.baseSha + '. Head: ' + fix.headSha + '. Read the diff with: git -C ' + A.fixDir + ' diff -U10 ' + fix.baseSha + '..' + fix.headSha + ' -- . \':(exclude)package-lock.json\'',
      'Your review is read-only: do not change the working tree, the index or any branch.',
      '',
      '## The findings under verification',
      '',
      listFindings(toFix),
      '',
      '## What the fixer reported per finding',
      '',
      fix.perFinding.map(p => p.index + '. ' + p.outcome + ': ' + p.note).join('\n'),
      '',
      'Verdict every finding by its number: addressed only when the specific defect no longer exists (or, for a contested finding, when the fixer\'s reason is right: say so in the evidence). Then inspect the fix diff for anything the fix itself broke and report it as newBreakage with a severity. Do not re-review code the fix did not touch. Do not re-run the whole suite; run one focused test only if reading raises a specific doubt. Do not dispatch subagents.',
    ].join('\n'), { schema: REREVIEW_SCHEMA, phase: 'Re-review', label: 're-review of fix wave', model: A.reviewModel, effort: 'high' })
  }
}

const short = f => '[' + f.severity + '/' + f.verdict + '] ' + f.title + ' (' + f.location + ')'
return {
  summaries: reviewed.filter(Boolean).map(r => ({ lens: r.lens, summary: r.summary, died: !!r.died, verifierDied: !!r.verifierDied })),
  raised: all.map(short),
  notFixedByDesign: all.filter(f => f.verdict === 'confirmed' && f.severity === 'Minor' && !f.fixBeforeRelease).map(f => f.title + ' (' + f.location + '): ' + f.detail),
  unverified: all.filter(f => f.verdict === 'unverified').map(f => f.title + ' (' + f.location + '): ' + f.detail),
  triage: triage.map(t => t.decision + ': ' + t.item + ' — ' + t.reason),
  toFix: toFix.map((f, i) => (i + 1) + '. [' + f.severity + '] ' + f.title + ' (' + f.location + ')'),
  fix: fix ? { status: fix.status, base: fix.baseSha, head: fix.headSha, commits: fix.commits, testSummary: fix.testSummary, perFinding: fix.perFinding.map(p => p.index + '. ' + p.outcome + ': ' + p.note), concerns: fix.concerns } : null,
  rereview: rereview ? { open: rereview.verdicts.filter(v => !v.addressed).map(v => v.index + ': ' + v.evidence), newBreakage: rereview.newBreakage.map(f => '[' + f.severity + '] ' + f.title + ' (' + f.location + '): ' + f.detail) } : null,
}
