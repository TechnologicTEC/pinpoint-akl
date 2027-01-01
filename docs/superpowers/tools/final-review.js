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
const PLAN = REPO + '/docs/superpowers/plans/2027-01-01-phase-1-solo-core.md'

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

const COMMON = [
  'The project: Pinpoint AKL (working title), an original street-view guessing game set only in Auckland, New Zealand. It is a static Vite + React + TypeScript site on GitHub Pages. In this first phase a guest plays five-round solo games on eight Auckland maps entirely in the browser; Street View and maps come from the Google Maps JavaScript API when a key is configured, and from mock providers otherwise (all automated tests use the mocks).',
  '',
  'The repository is at ' + REPO + ' on branch main. This is the whole-project review before the phase is released: every task was already reviewed on its own, so look for what per-task reviews cannot see: problems between parts, and problems in the whole.',
  '',
  'Authorities: the design spec at ' + SPEC + ' (binding; its "Constraints", "Core rules", "Locations", "Client architecture" and "Platform rules" sections cover this phase) and the "Global Constraints" section near the top of the plan at ' + PLAN + '.',
  '',
  'Ground rules:',
  '- Your review is read-only on ' + REPO + ': do not change the working tree, the index or any branch there. To experiment, copy what you need to a scratch directory under ' + A.scratch + ' and work there.',
  '- Do not read package-lock.json, data/geo/suburbs.geojson or the long generated list in src/data/seedLocations.ts beyond its first lines; they are data.',
  '- Do not dispatch subagents.',
  '- Report only defects you can point at with file:line and explain concretely. No style preferences, no speculative "could be cleaner". Severity: Critical = data loss, security hole, or the game unplayable; Important = wrong or fragile behaviour a player or the owner would hit, a broken spec rule, or a maintainability trap; Minor = everything else worth writing down.',
  '- Calibrate: most of this code has been reviewed once. A short list of real defects is the right outcome; an empty list is acceptable if that is the truth.',
].join('\n')

const LENSES = [
  {
    key: 'correctness',
    title: 'Correctness and robustness',
    ask: [
      'Read all of the non-test source under src (about 4,600 lines), then the tests where you need them, plus vite.config.ts, playwright.config.ts, the two GitHub workflows and package.json.',
      'Look for: logic errors; asynchronous state bugs in the game screen (stale responses applied after the game or round changed, double submits, effects that do not clean up, timers that outlive their round); state-machine holes; the in-browser backend losing or corrupting a game (storage full, two tabs, a reload mid-round); listeners or Google objects that leak; wrong effect dependencies; error paths that leave the player stuck; build and deploy configuration that would break on GitHub Pages (base path, hash routing, lazy chunks); CI that would pass when it should fail.',
      'You may run focused commands to confirm a suspicion (npm test -- <file>, a small script), in a scratch copy.',
      'You are also the one who triages the deferred minor findings from the per-task reviews: read ' + A.minorsFile + ' and, for each line, check the current code and decide fix-now (real, cheap, worth doing before release), defer (real but fine to leave for a later phase) or obsolete (no longer true). Put those decisions in triage. Do not repeat them as findings unless one is actually Important.',
    ].join('\n'),
  },
  {
    key: 'compliance',
    title: 'Spec, platform rules, terms and security',
    ask: [
      'Check the implementation against the design spec and the plan\'s Global Constraints, rule by rule. In particular:',
      '- Google billing rule: one panorama object and at most two map objects for the life of the game screen, kept mounted and hidden, reused by the summary and by Play again. Trace it through src/game, src/pano and src/map.',
      '- Panorama lookup rule: sources google and outdoor together, accept only Google copyright with at least one link, never give the viewer a bare position, retries on unknown errors, everything short-circuits after gm_authFailure.',
      '- No position returned by Google is stored, sent, logged or exposed to the rest of the app. Scoring uses the game\'s own coordinates.',
      '- The guess map never offers Street View; Google\'s logo and terms stay visible.',
      '- The About page carries the required Google notices and the two data credit lines exactly as the spec words them.',
      '- Originality: search the product (src, index.html, README.md, e2e, scripts, workflow files, commit-independent text) for the name of any other game or wording lifted from one. Files under docs are project records and are outside this check.',
      '- Secrets: no key or token committed anywhere; the Google key reaches the build only through the environment; workflows use least-privilege permissions and cannot leak the secret to pull requests from forks.',
      '- Security of the page itself: no HTML injection (dangerouslySetInnerHTML or equivalents with untrusted input), external links carry rel noopener noreferrer, nothing is fetched from third-party hosts besides Google Maps.',
      '- README accuracy: every command exists; nothing in it contradicts the verified Google facts in ' + REPO + '/docs/superpowers/research/2027-01-01-digest.md (read its google-facts part: in particular what the per-day Maps JavaScript API quota does and does not cap, and the free-trial note). Flag any instruction that would mislead the owner.',
      '- Scoring and distance: the formula and constants in the spec\'s "Core rules", including the fixture file.',
      'Report each broken or weakened rule as a finding with the spec sentence it breaks.',
    ].join('\n'),
  },
  {
    key: 'experience',
    title: 'Accessibility, usability and responsive behaviour',
    ask: [
      'Verify by doing. In a scratch copy (or from the repository without changing it: building writes only to dist, which is git-ignored, so build in a scratch copy to be safe), build with VITE_MAPS_PROVIDER=mock, serve it with npx vite preview on a free port, and drive it with the Playwright already installed on this machine (require(\'playwright\') works from any directory; chromium.launch() needs no options; do not install browsers). Stop the server you started when you finish.',
      'Play complete games at 1440 x 900 and at 390 x 844 (touch), and at 360 x 640. Use only the keyboard for one full game (Tab, Enter, Space, the R and N keys, Escape). Try: the play picker with every movement setting and a 30 second timer; letting a timer run out with and without a pin; reloading mid-round; leaving a game; opening a game link that does not exist; the About page.',
      'Look for: controls that cannot be reached or operated by keyboard; focus that is lost or lands somewhere useless after a phase change; missing accessible names (check the accessibility tree); announcements missing for results and errors; text contrast below WCAG AA (compute it from the tokens in src/ui/theme.css for the pairs actually used); touch targets under 44 px; content clipped, overlapping or scrolling sideways at the three sizes; motion that ignores prefers-reduced-motion; copy that is unclear, inconsistent or not NZ English; states with no feedback (loading, busy, error).',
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
log('Findings: ' + all.length + ' raised, ' + all.filter(f => f.verdict === 'confirmed').length + ' confirmed, ' + toFix.length + ' to fix (including ' + triage.filter(t => t.decision === 'fix-now').length + ' triaged minors)')

let fix = null
let rereview = null
if (toFix.length) {
  phase('Fix')
  fix = await agent([
    'You are the single fixer for the whole-project review of Pinpoint AKL, an original street-view guessing game set in Auckland (a static Vite + React + TypeScript site). Three reviewers read the whole project; every finding below was then confirmed by an independent sceptic, or is a deferred minor from an earlier review that was judged worth fixing now.',
    '',
    'Work from: ' + A.fixDir + ' (a git worktree on its own branch with dependencies installed). Authorities: the design spec at ' + SPEC + ' and the "Global Constraints" section near the top of ' + PLAN + '. Read the spec sections a finding cites before you fix it.',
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
    '4. Rules that must keep holding: exactly one PanoView, one GuessMap and one ResultMap mounted for the life of the game screen, hidden with size-preserving CSS; no position from the panorama provider stored or sent; colours only from the tokens in src/ui/theme.css; every control keyboard-operable with a visible focus ring; original wording only.',
    '5. Run the full gate once at the end: npm run lint && npm test && npm run build, then the end-to-end tests with PW_CHROMIUM_PATH=' + A.chromium + ' npm run test:e2e -- --trace off. All must pass with pristine output. Stop any server you start.',
    '6. Commit on the current branch in a few logical commits (subject: fix: <what>), with the attribution trailer lines your harness specifies. Do not push. Do not switch branches.',
    '',
    'Do not dispatch subagents.',
    '',
    'Return the structured result: status, baseSha, headSha, commits, testSummary, one perFinding entry per finding number (fixed, contested or not-fixed, with a short note), and concerns.',
  ].join('\n'), { schema: FIX_SCHEMA, phase: 'Fix', label: 'fix wave', model: A.fixModel, effort: 'high' })

  if (fix && fix.status !== 'BLOCKED' && fix.headSha && fix.headSha !== fix.baseSha) {
    phase('Re-review')
    rereview = await agent([
      'You are re-reviewing the single fix wave of a whole-project review (Pinpoint AKL, a static Vite + React + TypeScript site). Your job is to verdict each finding and inspect the fix diff, nothing else.',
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
