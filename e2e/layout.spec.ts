import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { checkScreen, PHONES, WIDE } from '../e2e-server/screenCheck';

// The pages that need the server, in a copy of the site that was built without one.
const PAGES = [
  'daily',
  'c/abcd2345',
  'streak',
  'party',
  'party/ABCDEF',
  'ranked',
  'maps',
  'maps/new',
  'maps/abcd2345/edit',
  'explore',
  'friends',
  'leaderboards',
  'profile',
  'admin/pool',
];

test('every page that needs the server says so, and fits the screen', async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  for (const path of PAGES) {
    await page.goto(`/#/${path}`);
    await expect(page.getByTestId('online-required')).toBeVisible();
    await checkScreen(page, `local-${path.replaceAll('/', '-')}`, isMobile ? PHONES : WIDE);
  }
});

test('the build says which commit it is of', async ({ request }) => {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  expect(await (await request.get('/commit.txt')).text()).toBe(commit);
});
