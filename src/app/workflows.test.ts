// @vitest-environment node
/// <reference types="node" />
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/deploy/is-older.sh');
const workflow = (name: string) => readFileSync(`.github/workflows/${name}.yml`, 'utf8');

describe('scripts/deploy/is-older.sh', () => {
  // Nothing of the machine's own set-up of Git, nor of a hook that the tests run in.
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  let repo: string;
  let first: string;
  let second: string;
  let third: string;
  let unrelated: string;

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  function commit(message: string): string {
    git('commit', '--quiet', '--allow-empty', '--message', message);
    return git('rev-parse', 'HEAD');
  }
  /** Whether the script says that `candidate` is older than what the site serves. */
  function isOlder(candidate: string, live: string): boolean {
    const { status, stderr } = spawnSync('bash', [SCRIPT, candidate, live], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    expect(stderr).toBe('');
    return status === 0;
  }

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'pinpoint-deploy-'));
    git('init', '--quiet');
    first = commit('first');
    second = commit('second');
    third = commit('third');
    git('checkout', '--quiet', '--orphan', 'other');
    unrelated = commit('unrelated');
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('says so of a commit that the live one came after', () => {
    expect(isOlder(second, third)).toBe(true);
    expect(isOlder(first, third)).toBe(true);
  });

  it('says so of none that is newer, the same or unrelated', () => {
    expect(isOlder(third, second)).toBe(false);
    expect(isOlder(second, second)).toBe(false);
    expect(isOlder(unrelated, third)).toBe(false);
    expect(isOlder(third, unrelated)).toBe(false);
  });

  it.each([
    ['nothing', ''],
    ['a commit this repository has not got', 'f'.repeat(40)],
    ['a page in its place', '<!doctype html><title>Not found</title>'],
    ['a branch', 'master'],
    ['an option', '--help'],
  ])('says so of none when the site answers with %s', (_, live) => {
    expect(isOlder(second, live)).toBe(false);
  });
});

describe('the deploy workflow', () => {
  const deploy = workflow('deploy');

  it('has the whole history to compare commits in, and looks past the cache for the live one', () => {
    expect(deploy).toContain('fetch-depth: 0');
    expect(deploy).toMatch(/commit\.txt\?\S*GITHUB_RUN_ID/);
    expect(deploy).toContain('bash scripts/deploy/is-older.sh "$COMMIT" "$live"');
  });

  it('compares only when CI started it: one started by hand always deploys', () => {
    const [, check] = deploy.split('- id: live');
    expect(check.trimStart()).toMatch(/^name: .*\n\s+if: github\.event_name == 'workflow_run'\n/);
  });

  it('does nothing more once the live site is found to be newer', () => {
    const [, after] = deploy.split('scripts/deploy/is-older.sh');
    const steps = after.split(/\n {6}- /).slice(1);
    expect(steps.length).toBeGreaterThan(3);
    for (const step of steps) expect(step).toContain("if: steps.live.outputs.newer != 'true'");
  });
});

describe('the CI workflow', () => {
  it('keeps what both browser jobs leave behind when they fail, for a week', () => {
    const jobs = workflow('ci').split(/\n {2}(?=\w+:\n)/);
    for (const name of ['e2e', 'server']) {
      const job = jobs.find((each) => each.startsWith(`${name}:`))!;
      const [, upload] = job.split('uses: actions/upload-artifact@');
      expect(job).toMatch(/if: failure\(\)\n\s+uses: actions\/upload-artifact@/);
      expect(upload).toContain('test-results/');
      expect(upload).toContain('e2e/screenshots/');
      expect(upload).toContain('retention-days: 7');
    }
  });
});
