export const meta = {
  name: 'sdd-task-runner',
  description: 'Run plan tasks in parallel tracks: implement each task, review its diff independently, fix findings until the review is clean',
  phases: [
    { title: 'Implement', detail: 'one fresh implementer per task; tracks run in parallel, tasks within a track in order' },
    { title: 'Review', detail: 'independent spec-compliance and quality review of each task diff, and scoped re-reviews of fixes' },
    { title: 'Fix', detail: 'fix open findings, up to the round cap per task' },
  ],
}

const A = args
const MAX_ROUNDS = A.maxFixRounds || 5
const briefOf = n => A.workspace + '/task-' + n + '-brief.md'
const reportOf = n => A.workspace + '/task-' + n + '-report.md'
const ctxOf = n => A.workspace + '/task-' + n + '-context.md'
const notesOf = n => A.workspace + '/task-' + n + '-review-notes.md'
const M = A.models || {}
function withModel(o, model) { if (model) o.model = model; return o }

const FINDING = {
  type: 'object',
  properties: {
    severity: { type: 'string', enum: ['Critical', 'Important', 'Minor'] },
    title: { type: 'string', description: 'One line naming the defect' },
    location: { type: 'string', description: 'file:line' },
    detail: { type: 'string', description: 'What is wrong, why it matters, and how to fix it. Under 90 words.' },
    planMandated: { type: 'boolean', description: 'True only when the brief or plan text explicitly requires the very thing this finding objects to' },
  },
  required: ['severity', 'title', 'location', 'detail'],
}
const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['DONE', 'DONE_WITH_CONCERNS', 'BLOCKED', 'NEEDS_CONTEXT'] },
    baseSha: { type: 'string', description: 'git rev-parse HEAD recorded before your first change' },
    headSha: { type: 'string', description: 'git rev-parse HEAD after your last commit' },
    commits: { type: 'array', items: { type: 'string' }, description: 'short SHA + subject, one per commit' },
    testSummary: { type: 'string', description: 'One line, e.g. "lint clean, 42/42 tests, build ok, output pristine"' },
    concerns: { type: 'array', items: { type: 'string' }, description: 'Each under 40 words. Empty when none.' },
    blockedOn: { type: 'string', description: 'Only when BLOCKED or NEEDS_CONTEXT: exactly what you need' },
  },
  required: ['status', 'baseSha', 'headSha', 'commits', 'testSummary', 'concerns'],
}
const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    specCompliant: { type: 'boolean' },
    taskQuality: { type: 'string', enum: ['Approved', 'Needs fixes'] },
    findings: { type: 'array', items: FINDING },
    cannotVerify: { type: 'array', items: { type: 'string' }, description: 'Requirements you could not verify from the diff alone, and what the controller should check. Each under 40 words.' },
    strengths: { type: 'array', items: { type: 'string' }, description: 'At most three, each under 25 words' },
    reasoning: { type: 'string', description: 'One or two sentences of technical assessment' },
  },
  required: ['specCompliant', 'taskQuality', 'findings', 'cannotVerify', 'reasoning'],
}
const REREVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: 'The number of the finding in the list you were given' },
          addressed: { type: 'boolean', description: 'True only when the specific defect no longer exists' },
          evidence: { type: 'string', description: 'file:line evidence, under 40 words' },
        },
        required: ['index', 'addressed', 'evidence'],
      },
    },
    newFindings: { type: 'array', items: FINDING, description: 'Breakage the fix itself introduced. Empty when clean.' },
    outOfScope: { type: 'array', items: { type: 'string' }, description: 'Issues entirely outside the fix diff. Non-blocking. Each under 40 words.' },
  },
  required: ['verdicts', 'newFindings', 'outOfScope'],
}

const NO_SUBAGENTS = [
  '## You Do Not Dispatch Subagents',
  '',
  'Do all of this work yourself. Never spawn a subagent to do part of it, and never spawn a reviewer or a second opinion. This process already provides every review seat the work gets; one you spawn duplicates it at full cost and its verdict counts for nothing.',
].join('\n')

function implPrompt(track, task) {
  return [
    'You are implementing Task ' + task.n + ': ' + task.name,
    '',
    '## Task Description',
    '',
    'Read your task brief first: ' + briefOf(task.n),
    'It holds your task\'s full text from the plan. Exact values (names, signatures, numbers, test cases, data-testid strings) live in the brief: use them verbatim.',
    'Then read the "Global Constraints" section near the top of the plan file at ' + track.dir + '/' + A.planRel + ': those constraints bind you. Read only that section there, not the other tasks.',
    '',
    '## Context',
    '',
    'Read the dispatch context next: ' + ctxOf(task.n),
    'It holds the background and the decisions the brief cannot know, and it binds you as much as the brief does.',
    '',
    '## Before You Begin',
    '',
    'If anything about the requirements, the approach or a dependency is unclear and a wrong guess would matter, do not guess: finish with status NEEDS_CONTEXT and put the specific questions in blockedOn.',
    '',
    '## Your Job',
    '',
    '1. Record BASE: run git rev-parse HEAD in your working directory before you change anything.',
    '2. Implement exactly what the task specifies, test-first as the task steps say: write the failing test, watch it fail for the expected reason, implement, watch it pass.',
    '3. Run the focused tests while iterating. Before committing, run the full gate once: npm run lint && npm test && npm run build. All three must pass with pristine output (no warnings or stray console noise).',
    '4. Commit on the current branch of your working directory. Do not push. Do not switch or create branches. Touch only the files your task lists; if the task truly cannot be completed without touching another file, keep the change minimal and name it in concerns.',
    '5. Self-review, then report.',
    '',
    'Work from: ' + track.dir + ' (a git checkout with dependencies already installed; run every command from there). Do not add npm dependencies unless the task cannot be done without one; if you add one, name it in concerns.',
    '',
    'Commit messages: the short imperative subject the brief gives, then the attribution trailer lines your harness specifies (Co-Authored-By and Claude-Session).',
    '',
    NO_SUBAGENTS,
    '',
    '## Code Organization',
    '',
    '- Follow the file structure defined in the brief. Each file has one clear responsibility with a well-defined interface.',
    '- If a file is growing beyond the plan\'s intent, finish and report DONE_WITH_CONCERNS rather than restructuring on your own.',
    '- Follow the patterns already in the codebase. Do not restructure anything outside your task.',
    '',
    '## When You\'re in Over Your Head',
    '',
    'It is always fine to stop and say the task is too hard or underspecified. Bad work is worse than no work. Report BLOCKED with what you tried and what you need.',
    '',
    '## Before Reporting Back: Self-Review',
    '',
    'Read your own diff with fresh eyes. Completeness: every file, exported name and test assertion the brief names. Quality: clear names, clean code. Discipline: nothing beyond what was requested. Testing: tests verify real behaviour, not mocks; output pristine. Fix what you find before reporting.',
    '',
    '## Report',
    '',
    'Write your full report to ' + reportOf(task.n) + ':',
    '- what you implemented (or attempted, if blocked)',
    '- what you tested and the results',
    '- TDD evidence: RED (command, relevant failing output, why that failure was expected) and GREEN (command, passing output)',
    '- files changed',
    '- self-review findings, if any, and any concerns',
    '',
    'Then return the structured result: status, baseSha (the BASE you recorded), headSha (git rev-parse HEAD after your last commit), commits, testSummary, concerns, and blockedOn when status is BLOCKED or NEEDS_CONTEXT. Use DONE_WITH_CONCERNS when the work is complete but you doubt its correctness. Never silently produce work you are unsure about.',
  ].join('\n')
}

function reviewPrompt(track, task, base, head) {
  return [
    'You are reviewing one task\'s implementation: first whether it matches its requirements, then whether it is well built. This is a task-scoped gate, not a merge review; a broad whole-branch review happens separately after all tasks are complete.',
    '',
    '## What Was Requested',
    '',
    'Read the task brief: ' + briefOf(task.n),
    '',
    'Global constraints that bind this task: read the "Global Constraints" section near the top of the plan file at ' + track.dir + '/' + A.planRel + ' (that section only).',
    '',
    'Named in-scope checks for this task, and anything the dispatch asked for beyond the brief: read ' + notesOf(task.n),
    '',
    '## What the Implementer Claims They Built',
    '',
    'Read the implementer\'s report: ' + reportOf(task.n),
    '',
    '## Diff Under Review',
    '',
    'Base: ' + base,
    'Head: ' + head,
    'First generate the diff file by running exactly: bash ' + A.skillDir + '/scripts/review-package -C ' + track.dir + ' ' + A.planRel + ' ' + base + ' ' + head,
    'It prints the path of the file it wrote. Read that file once: it contains the commit list, a stat summary and the full diff with surrounding context, and it is your view of the change. The diff\'s context lines ARE the changed files: do not read a changed file separately unless a hunk you must judge is cut off mid-function, and say so if you do. If the script fails, fall back to git -C ' + track.dir + ' diff --stat ' + base + '..' + head + ' and git -C ' + track.dir + ' diff -U10 ' + base + '..' + head + '. Skip lock files and generated files when reading.',
    'Do not crawl the broader codebase. Inspect code outside the diff only to evaluate a concrete risk you can name: one focused check per named risk, and name both the risk and what you checked.',
    '',
    'Your review is read-only on this checkout. Do not mutate the working tree, the index, HEAD or branch state in any way.',
    '',
    NO_SUBAGENTS,
    '',
    '## Do Not Trust the Report',
    '',
    'Treat the implementer\'s report as unverified claims about the code. It may be incomplete, inaccurate or optimistic. Verify the claims against the diff. Design rationales in the report are claims too: a stated rationale never downgrades a finding\'s severity.',
    '',
    '## Tests',
    '',
    'The implementer already ran the tests and reported results with TDD evidence for exactly this code. Do not re-run the suite to confirm their report. Run a test only when reading the code raises a specific doubt that no existing run answers, and then one focused test. Warnings or other noise in the reported test output are findings.',
    '',
    '## Part 1: Spec Compliance',
    '',
    'Compare the diff against What Was Requested. Missing: requirements skipped, or claimed without being implemented. Extra: features not requested, over-engineering. Misunderstood: the right feature built the wrong way. Check every file, exported name, signature, value and test assertion the brief names. If a requirement cannot be verified from this diff alone, list it under cannotVerify instead of broadening your search.',
    '',
    '## Part 2: Code Quality',
    '',
    'Separation of concerns, error handling, DRY without premature abstraction, edge cases. Tests: do they verify real behaviour rather than mocks, and cover the task\'s edge cases? Structure: one clear responsibility per file, following the plan\'s file structure.',
    '',
    '## Calibration',
    '',
    'Categorise by actual severity. Important means this task cannot be trusted until it is fixed: incorrect or fragile behaviour, a missed requirement, or maintainability damage you would block a merge over (verbatim duplication of a logic block, swallowed errors, tests that assert nothing). "Coverage could be broader" and polish suggestions are Minor. If the brief explicitly mandates something this rubric calls a defect, report it as Important with planMandated true.',
    '',
    '## Result',
    '',
    'Return the structured result. specCompliant is false when anything is missing, extra or misunderstood, and every such issue must ALSO appear in findings with severity Critical or Important. taskQuality is "Needs fixes" when any Critical or Important finding exists. Every finding carries a file:line location.',
  ].join('\n')
}

function listFindings(findings) {
  return findings.map((f, i) => (i + 1) + '. [' + f.severity + '] ' + f.title + ' (' + f.location + ')\n   ' + f.detail).join('\n')
}

function fixPrompt(track, task, open, round) {
  const framing = round >= 4
    ? 'A prior implementer attempted this task ' + (round - 1) + ' times; you own it now. Read the report file for what was tried.'
    : 'The report file is the record of what was built and why.'
  return [
    'You are fixing review findings on Task ' + task.n + ': ' + task.name + ' (fix round ' + round + ' of at most ' + MAX_ROUNDS + ').',
    '',
    'An independent task review found the issues below. ' + framing,
    '',
    'Read the task brief (your requirements): ' + briefOf(task.n),
    'The "Global Constraints" section near the top of the plan file at ' + track.dir + '/' + A.planRel + ' also binds you: read that one section.',
    'Read the implementer\'s report, including any earlier fix reports at its end: ' + reportOf(task.n),
    'Read the dispatch context too (decisions the brief cannot know): ' + ctxOf(task.n),
    '',
    '## Open findings: fix every one',
    '',
    listFindings(open),
    '',
    '## Your job',
    '',
    '1. Record FIX_BASE: run git rev-parse HEAD before changing anything.',
    '2. Fix each finding at its root. If you are convinced a finding is wrong, do not silently skip it: fix what is real, leave the contested code alone, and explain in concerns which finding you contest and why.',
    '3. Re-run the tests that cover the amended code, then the full gate once: npm run lint && npm test && npm run build. Output must be pristine.',
    '4. Commit on the current branch. Do not push, do not switch or create branches. Subject: fix: <what you fixed>. Add the attribution trailer lines your harness specifies.',
    '5. Append a fix report to ' + reportOf(task.n) + ': what you changed for each finding, the covering tests you ran, the command, and the output.',
    '',
    'Work from: ' + track.dir,
    'Change nothing the findings do not require.',
    '',
    NO_SUBAGENTS,
    '',
    'Return the structured result: status, baseSha (FIX_BASE), headSha, commits, testSummary, concerns (including any finding you contest), and blockedOn if blocked.',
  ].join('\n')
}

function reReviewPrompt(track, task, open, fixBase, head, round) {
  return [
    'You are re-reviewing one task\'s fix round (Task ' + task.n + ', round ' + round + '). A previous review produced findings; an implementer has attempted to fix them. Your job is to verdict each finding and inspect the fix diff, nothing else.',
    '',
    '## The Task',
    '',
    'Read the task brief: ' + briefOf(task.n),
    '',
    '## The Findings Under Verification',
    '',
    listFindings(open),
    '',
    '## The Fix',
    '',
    'Read the implementer\'s report (fix reports are appended at the end): ' + reportOf(task.n),
    '',
    'Fix base: ' + fixBase + ' (the head the previous review saw)',
    'Head: ' + head,
    'First generate the diff file by running exactly: bash ' + A.skillDir + '/scripts/review-package -C ' + track.dir + ' ' + A.planRel + ' ' + fixBase + ' ' + head,
    'It prints the path of the file it wrote. Read that file once. If the script fails, fall back to git -C ' + track.dir + ' diff -U10 ' + fixBase + '..' + head + '.',
    '',
    'Your review is read-only on this checkout. Do not mutate the working tree, the index, HEAD or branch state in any way.',
    '',
    NO_SUBAGENTS,
    '',
    '## Scope',
    '',
    'Your scope is the findings list and the fix diff. Verdict every finding by its number. "Attempted" is not addressed: the specific defect must no longer exist. Inspect the fix diff for new problems the fix itself introduced and report them as newFindings with a severity. Do NOT re-review code the fix did not touch: an issue entirely outside the fix diff goes under outOfScope and blocks nothing.',
    '',
    '## Tests',
    '',
    'The implementer re-ran the tests covering the amended code and appended the results to the report file. Confirm the fix report names the covering tests and shows their output, and verify the claims against the diff. Do not re-run the suite. Run one focused test only when reading the code raises a specific doubt no existing run answers.',
  ].join('\n')
}

const short = f => '[' + f.severity + '] ' + f.title + ' (' + f.location + ')'

async function runTask(track, task) {
  const out = {
    track: track.key, n: task.n, name: task.name, status: 'clean',
    base: task.base || null, head: task.head || null,
    rounds: [], open: [], needsRuling: [], minors: [], cannotVerify: [], outOfScope: [],
    concerns: [], testSummary: '', reviewReasoning: '',
  }
  if (task.implement !== false) {
    const impl = await agent(implPrompt(track, task), withModel({
      schema: IMPL_SCHEMA, phase: 'Implement', label: 'implement T' + task.n, effort: task.effort || 'high',
    }, task.model || M.implement))
    if (!impl) { out.status = 'implementer_died'; return out }
    out.base = impl.baseSha; out.head = impl.headSha
    out.concerns = impl.concerns; out.testSummary = impl.testSummary
    if (impl.status === 'BLOCKED' || impl.status === 'NEEDS_CONTEXT') {
      out.status = impl.status; out.blockedOn = impl.blockedOn || '(no detail given)'
      return out
    }
  }
  const review = await agent(reviewPrompt(track, task, out.base, out.head), withModel({
    schema: REVIEW_SCHEMA, phase: 'Review', label: 'review T' + task.n, effort: task.reviewEffort || 'high',
  }, task.reviewModel || M.review))
  if (!review) { out.status = 'review_died'; return out }
  out.reviewReasoning = review.reasoning
  out.cannotVerify = review.cannotVerify
  out.minors = review.findings.filter(f => f.severity === 'Minor').map(short)
  out.needsRuling = review.findings.filter(f => f.severity !== 'Minor' && f.planMandated)
  let open = review.findings.filter(f => f.severity !== 'Minor' && !f.planMandated)
  if (!review.specCompliant && open.length === 0 && out.needsRuling.length === 0) {
    out.needsRuling.push({ severity: 'Important', title: 'Reviewer reported spec non-compliance without a blocking finding', location: 'n/a', detail: review.reasoning })
  }
  log('T' + task.n + ' review: ' + open.length + ' to fix, ' + out.minors.length + ' minor, ' + out.needsRuling.length + ' for ruling')

  let round = 0
  while (open.length && round < MAX_ROUNDS) {
    round++
    const fixBase = out.head
    const fix = await agent(fixPrompt(track, task, open, round), withModel({
      schema: IMPL_SCHEMA, phase: 'Fix', label: 'fix T' + task.n + ' round ' + round, effort: round >= 4 ? 'xhigh' : 'high',
    }, round >= 4 ? (M.escalate || task.model || M.implement) : (task.model || M.implement)))
    if (!fix || fix.status === 'BLOCKED' || fix.status === 'NEEDS_CONTEXT') {
      out.rounds.push({ round, note: fix ? 'fixer ' + fix.status + ': ' + (fix.blockedOn || '') : 'fixer died' })
      break
    }
    out.head = fix.headSha
    out.testSummary = fix.testSummary
    if (fix.concerns.length) out.concerns = out.concerns.concat(fix.concerns.map(c => 'fix round ' + round + ': ' + c))
    const rr = await agent(reReviewPrompt(track, task, open, fixBase, out.head, round), withModel({
      schema: REREVIEW_SCHEMA, phase: 'Review', label: 're-review T' + task.n + ' round ' + round, effort: 'medium',
    }, task.reviewModel || M.review))
    if (!rr) { out.rounds.push({ round, note: 're-review died', commits: fix.commits }); break }
    const stillOpen = open.filter((f, i) => {
      const v = rr.verdicts.find(x => x.index === i + 1)
      return !v || !v.addressed
    })
    const fresh = rr.newFindings.filter(f => f.severity !== 'Minor')
    out.minors = out.minors.concat(rr.newFindings.filter(f => f.severity === 'Minor').map(short))
    out.outOfScope = out.outOfScope.concat(rr.outOfScope)
    out.rounds.push({
      round, addressed: open.length - stillOpen.length, open: stillOpen.length + fresh.length,
      openTitles: stillOpen.concat(fresh).map(short), commits: fix.commits, fixBase, head: out.head,
    })
    open = stillOpen.concat(fresh)
    log('T' + task.n + ' fix round ' + round + ': ' + open.length + ' still open')
  }
  out.open = open
  if (open.length) out.status = 'open_findings'
  else if (out.needsRuling.length) out.status = 'needs_ruling'
  return out
}

async function runTrack(track) {
  const results = []
  for (const task of track.tasks) {
    const r = await runTask(track, task)
    results.push(r)
    if (r.status !== 'clean' && r.status !== 'needs_ruling') {
      log('Track ' + track.key + ' stopped at T' + task.n + ': ' + r.status)
      return { key: track.key, dir: track.dir, stoppedAt: task.n, tasks: results }
    }
  }
  return { key: track.key, dir: track.dir, stoppedAt: null, tasks: results }
}

const tracks = await parallel(A.tracks.map(t => () => runTrack(t)))
return { tracks }
