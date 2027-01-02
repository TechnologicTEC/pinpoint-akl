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
const PLAN = REPO + '/docs/superpowers/plans/2027-01-02-phase-3-live-multiplayer.md'
const PLAN2 = REPO + '/docs/superpowers/plans/2027-01-01-phase-2-accounts-shared-play.md'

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
  'The project: Pinpoint AKL (working title), an original street-view guessing game set only in Auckland, New Zealand. It is a static Vite + React + TypeScript site on GitHub Pages with a Supabase Postgres server. Phase 1 (solo games in the browser) and Phase 2 (guest accounts, saved games, leaderboards, a daily challenge, challenge links, Suburb Streak, profiles, an owner-only location pool page) are live and in use. Phase 3, under review now, adds live multiplayer: party lobbies joined by a six-character code, and live matches in five modes (Live Classic, Duel, Team Duel, Last One Standing, Suburb Survival). The design is "notify, then fetch": every state-changing RPC bumps the lobby\'s version and broadcasts only {version} with realtime.send on the private topic lobby:<lobby uuid>; clients answer a broadcast (and a 5-second fallback poll) by calling one snapshot RPC, get_lobby_state, which returns only what that player may see; a match moves on through an idempotent match_tick that any lobby member may call when a deadline passes. Game rules live in Postgres functions in a private `app` schema reached only through RPC wrappers in `public`. Street View and maps come from the Google Maps JavaScript API when a key is configured and from mock providers otherwise (all automated tests use the mocks). The five Phase 2 migrations (supabase/migrations/20270101*.sql) ARE applied to the hosted project, which holds real data, and must never be edited; the four Phase 3 migrations (supabase/migrations/20270102*.sql) have only ever run on the local stack, so they can still be edited in place.',
  '',
  'The repository is at ' + REPO + ' on branch main. This is the whole-project review before the phase is released: every task was already reviewed on its own, so look for what per-task reviews cannot see: problems between parts, and problems in the whole.',
  '',
  'Authorities: the design spec at ' + SPEC + ' (binding; "Live multiplayer" and "Platform rules" cover this phase) and the plan at ' + PLAN + ' (its "Global Constraints", "Review Focus", "Mode rules (server)", "RPC contract" and "Rulings made while planning" sections). Rulings in the plan override the spec where they differ. The "Global Constraints" of the Phase 2 plan at ' + PLAN2 + ' still bind.',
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
      'Read the four Phase 3 migrations under supabase/migrations in order (20270102000100_lobbies.sql, 20270102000200_matches.sql, 20270102000300_duels.sql, 20270102000400_elimination.sql), using the Phase 2 migrations as reference for the helpers they call; then the server tests where you need them (server-tests/party.ts, lobbies, realtime, matches, duels, elimination).',
      'Think like a player who wants to cheat or spoil a match for others, and like an operator who will apply these four migrations to a hosted Supabase project that already holds the Phase 2 schema and real data (where `postgres` is not a superuser, default privileges grant execute on new functions to anon and authenticated, and Realtime authorises a private channel by running the policies on realtime.messages as the subscribing user).',
      'Look for: any way to read a lobby or match without being a member, to subscribe to another lobby\'s topic, or to broadcast from a client; anything a snapshot shows during the guessing phase that it must not (another player\'s pin, the answer, its suburb, a distance or score, through results, errors or realtime payloads); any function that trusts the client for identity, score, time, round or team; ways to guess twice, to guess for or as an eliminated or departed player, to guess after the grace, to start, change or rematch without being host, or to act on a closed lobby; races (two guesses in the same instant, two ticks together, a guess landing as the deadline tick runs, a leave during a resolve, a bad-location report against a guess, start_match twice, two joins at the last seat) where a round could resolve twice, lose or double-count a guess, or deadlock on lock order; match_tick skipping a phase, advancing twice, or doing work when nothing is due; a match that can never end in any mode (everyone leaves, everyone eliminated together, ties, nobody guesses, the 30-round cap); each mode\'s rules against the plan\'s table (damage and multipliers, the duel countdown, elimination order and the two-at-a-time rule, survival lives, the farthest-pin rule and the wipe-out rule, Live Classic ties); XP and badges awarded more than once or farmable with throwaway guests or abandoned matches; host handover and lobby closing; limits (lobby creation, reactions, bad-location reports, the stale-location limit from Phase 2); the lobby clean-up job removing anything it should not; a Phase 2 function replaced in Phase 3 that silently dropped an earlier rule or grant (compare each `create or replace` with its predecessor); search_path and schema-qualification slips; grants by full signature (anon must gain nothing); SQL that will be slow with many lobbies (the snapshot runs for every member on every broadcast: membership lookups, indexes on code and foreign keys, per-row function calls); unbounded growth (realtime.messages, finished matches, closed lobbies); anything that will fail on the hosted platform (the realtime.send signature, policies on realtime.messages, cron) or that a later migration cannot fix without data loss.',
      'Confirm suspicions by running SQL against the local stack within the rules above.',
      'You are also the one who triages the deferred minor findings from the per-task reviews: read ' + A.minorsFile + ' and, for each line, check the current code and decide fix-now (real, cheap, worth doing before release), defer (real but fine to leave for a later phase) or obsolete (no longer true). Put those decisions in triage. Do not repeat them as findings unless one is actually Important.',
    ].join('\n'),
  },
  {
    key: 'client',
    title: 'Client integration, robustness and platform rules',
    ask: [
      'Read the non-test client source added or changed in this phase: src/lib/partyTypes.ts, src/online (partyApi.ts, realtime.ts, client.ts), src/api/index.ts, src/party (useLobby, clock, context, MatchScreen, match/*, modes/*), src/features/party, and the changes to src/app (routes, layout) and src/lib/types.ts; then tests where you need them, plus e2e-server/party.spec.ts, e2e-server/duel.spec.ts, e2e-server/helpers.ts and README.md. Use `git -C ' + REPO + ' diff 9771b27..HEAD --stat -- src` to see what the phase touched.',
      'Check, in particular:',
      '- Contract: every RPC name, argument name and result field the client uses against the SQL that defines it (supabase/migrations/20270102*.sql) and the plan\'s contract. A field the client reads that the server never sends, or an error code one side raises that the other does not handle, is a finding.',
      '- Realtime: the private channel is joined with the session\'s token and survives a token refresh; it resubscribes after a drop; it is removed on leave, unmount and navigation; there is never more than one channel or poll per lobby; with the websocket blocked entirely the 5-second poll alone keeps lobby and match moving; an older snapshot never replaces a newer one (version order); reactions.',
      '- Clocks: remaining time comes from the snapshot\'s server_now and deadline, not the device clock alone; match_tick is called when a deadline passes, without every client hammering it; a tab that was in the background catches up.',
      '- Asynchronous state: overlapping requests, responses applied after navigation, a double guess, a guess that lands after the round resolved (round_over), a reload or rejoin mid-round (pin, clock, score intact), a member who joined mid-match and waits, an eliminated player watching, a player who left, the host changing.',
      '- Server down or slow in the middle of a party: errors are said plainly, no page spins forever or dead-ends, and the party pages explain themselves when the server cannot be reached while solo play still works.',
      '- Google billing rule: exactly one panorama object, one guess map and one result map for the life of the match screen, across rounds, phases and all five modes, created only on a screen reached by a person\'s click. Nothing Google returns is stored, sent or logged except panorama IDs; panorama IDs are never logged or committed.',
      '- Earlier phases: the shared files this phase changed (src/online/client.ts, src/api/index.ts, src/lib/types.ts, routes, layout) still serve solo games, the daily, challenges, Suburb Streak and the pool page exactly as before.',
      '- Originality: search the product (src, index.html, README.md, e2e, e2e-server, scripts, workflows) for the name of any other game or wording lifted from one; the mode names must be the plan\'s own. Files under docs are project records and outside this check.',
      '- README accuracy: every command, path, page address and quoted label exists; nothing would mislead the owner.',
      'You may run focused commands to confirm a suspicion (npm test -- <file>, a small script) in a scratch copy.',
    ].join('\n'),
  },
  {
    key: 'experience',
    title: 'Experience on the real client and server: usability, accessibility, responsive behaviour',
    ask: [
      'Verify by doing, against the local stack. In a scratch copy of the repository, build with VITE_MAPS_PROVIDER=mock VITE_BACKEND=supabase VITE_SUPABASE_URL=<API_URL from .env.stack> VITE_SUPABASE_PUBLISHABLE_KEY=<ANON_KEY from .env.stack>, serve it with npx vite preview on a free port, and drive it with the Playwright already installed on this machine (require(\'playwright\') works from any directory; chromium.launch() needs no options; do not install browsers). Stop the server you started when you finish. The stack already holds seeded locations (mock panorama IDs of the form mock-<lat>,<lng>, which give away the answer for testing) and the suburbs; if a map you need has none, say so rather than reseeding. e2e-server/helpers.ts shows how the existing tests drive the pages. e2e-server/party.spec.ts and duel.spec.ts show how to drive several players at once.',
      'Use two or three browser contexts at once (each is its own fresh guest), at 1440 x 900, at 390 x 844 (touch) and at 360 x 640. Create a party; join it by code and by the invite link; set ready; as host change the mode, map and round time and watch the others\' lobby follow; try to start with the wrong number of players; then play a whole match in each of the five modes (Duel needs exactly two players, Team Duel one on each team, Last One Standing and Suburb Survival three). In those matches: have everyone guess early and watch the round end without waiting for the clock; let a round time out; reload one player mid-round; close one player\'s context mid-match; have the host leave in the lobby and mid-match; go back to the lobby afterwards and play again; send reactions; open a party address with an unknown code; join a party while its match is running. Play one whole match with the keyboard only. Then block the Realtime websocket for one player and confirm the match still moves for them within a few seconds; then block every request to the stack (page.route) and confirm the party pages say what is unavailable while a solo game still plays.',
      'Look for: flows that dead-end or leave a player waiting with nothing said; clocks that disagree between players or jump; results that reach one player late; a player who cannot tell who won, why they lost health or a life, or why they are out; mode rules that are never explained; wording that is unclear, inconsistent between pages, or not NZ English; controls that cannot be reached or operated by keyboard; focus lost or left somewhere useless after a phase change; missing accessible names and announcements (round start, results, elimination, the winner; check the accessibility tree); text contrast below WCAG AA for the token pairs actually used (src/ui/theme.css); touch targets under 44 px; content clipped, overlapping or scrolling sideways at the three sizes, especially scoreboards, health bars, lives, team lists and a lobby of ten players with long nicknames; states with no feedback (loading, busy, empty, error); anything that looks unfinished beside the earlier pages.',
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
    'Work from: ' + A.fixDir + ' (a git worktree on its own branch with dependencies installed). Authorities: the design spec at ' + SPEC + ' and the "Global Constraints", "Mode rules (server)" and "RPC contract" sections of ' + PLAN + ' (the Phase 2 plan\'s "Global Constraints" at ' + PLAN2 + ' still bind). Read the spec sections a finding cites before you fix it.',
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
    '4. Rules that must keep holding: the plan\'s "Global Constraints" (server layout, grants by signature, create or replace only, errors through app.fail, no identity or answers from the client); exactly one PanoView, one GuessMap and one ResultMap mounted for the life of the game screen; nothing Google returns stored or logged except panorama IDs; colours only from the tokens in src/ui/theme.css; every control keyboard-operable with a visible focus ring; original wording only. Realtime payloads never carry game state, and a snapshot never shows a pin or the answer before its round resolves. The Phase 2 migrations (supabase/migrations/20270101*.sql) are live on the hosted project: never edit them; to change a function they define, `create or replace` it with the same signature in a Phase 3 migration. The four Phase 3 migrations (20270102*.sql) have never been applied to a hosted project, so fix their SQL in place in the migration that defines it, and keep every later `create or replace` of the same function consistent. Do not change the RPC contract unless a finding requires it; if you do, change server, client, tests and the plan\'s contract table together and say so in concerns.',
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
