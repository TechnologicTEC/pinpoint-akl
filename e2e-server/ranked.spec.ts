import { expect, test, type Page } from '@playwright/test';
import {
  answer,
  farFrom,
  guessInMatch,
  newGuest,
  nickname,
  screenshot,
  withRankedQueue,
} from './helpers';

const RESULTS_MS = 12_000; // the 8 s that results stay up, and some over
// The server drops a player it has not heard from for 15 s.
const FORGOTTEN_MS = 16_000;

// Each test waits for its turn with the one queue.
test.beforeEach(() => test.setTimeout(240_000));

/** A new guest on the ranked page. */
async function newRival(page: Page): Promise<{ page: Page; name: string }> {
  await page.goto('/#/ranked');
  await expect(page.getByTestId('ranked-rating')).toHaveText('1,000');
  return { page, name: await nickname(page) };
}

const findMatch = (page: Page) => page.getByTestId('ranked-find').click();

/** Both are in the first round of one duel, within the 5 s that an expectation waits. */
async function expectSameDuel(a: Page, b: Page) {
  for (const page of [a, b]) {
    await expect(page.getByTestId('match-round')).toHaveText('Round 1');
    await expect(page.getByTestId('match-player')).toHaveCount(2);
  }
  expect(a.url()).toBe(b.url());
}

/** Two players press Find a match, and get each other. */
async function pairUp(a: Page, b: Page) {
  await withRankedQueue(async () => {
    await findMatch(a);
    await expect(a.getByRole('status', { name: 'Queue' })).toHaveText('Looking for an opponent…');
    await findMatch(b);
    await expectSameDuel(a, b);
  });
}

/** The month's board, as far down as its 50 places go: everyone's name, in order. */
async function namesOnBoard(page: Page): Promise<string[]> {
  await expect(page.getByTestId('ranked-board')).toBeVisible();
  return page.getByTestId('ranked-board').getByRole('rowheader').getByRole('link').allTextContents();
}

const boardRow = (page: Page, name: string) =>
  page
    .getByTestId('ranked-board')
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name, exact: true }) });

test('moves both ratings by a duel that is played out', async ({ page, browser }) => {
  const { page: a, name: nameA } = await newRival(page);
  const { page: b, name: nameB } = await newRival(await newGuest(browser, '/'));
  await pairUp(a, b);
  const street = await answer(a);
  expect(await answer(b)).toEqual(street);
  await screenshot(a, 'ranked-round');

  await guessInMatch(a, street);
  await guessInMatch(b, farFrom(street));
  for (const page of [a, b])
    await expect(page.getByText(new RegExp(`^${nameB} takes [\\d,]+ damage$`))).toBeVisible();
  for (const page of [a, b])
    await expect(page.getByTestId('match-round')).toHaveText('Round 2', { timeout: RESULTS_MS });
  const next = await answer(a);
  await guessInMatch(a, next);
  await guessInMatch(b, farFrom(next));

  await expect(a.getByRole('heading', { name: 'You won!' })).toBeVisible({ timeout: RESULTS_MS });
  await expect(b.getByRole('heading', { name: `${nameA} won` })).toBeVisible();
  await expect(a.getByTestId('ranked-change')).toHaveText('Rating 1,016 (+16)');
  await expect(b.getByTestId('ranked-change')).toHaveText('Rating 984 (−16)');
  await expect(a.getByText('+200 XP')).toBeVisible();
  await expect(b.getByText('+100 XP')).toBeVisible();
  await screenshot(a, 'ranked-won');
  await screenshot(b, 'ranked-lost');

  await b.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(b).toHaveURL(/#\/ranked$/);
  await expect(b.getByTestId('ranked-rating')).toHaveText('984');
  const names = await namesOnBoard(b);
  expect(names).toContain(nameA);
  expect(names.indexOf(nameB)).toBeGreaterThan(names.indexOf(nameA));
  await expect(boardRow(b, nameA).getByRole('cell')).toHaveText([/^\d+$/, '1,016', '1', '1']);
  await expect(boardRow(b, nameB).getByRole('cell')).toHaveText([/^\d+$/, '984', '1', '0']);
  await expect(boardRow(b, nameB)).toContainText('You');
  await screenshot(b, 'ranked-board');

  await withRankedQueue(async () => {
    await a.getByTestId('ranked-again').click();
    await expect(a.getByText(/seconds? so far/)).toBeVisible();
    await expect(a.getByTestId('ranked-rating')).toHaveText('1,016');
    await screenshot(a, 'ranked-again');
    await a.getByTestId('ranked-cancel').click();
    await expect(a.getByTestId('ranked-find')).toBeVisible();
  });
  await b.context().close();
});

test('counts leaving as a loss, and says so first', async ({ page, browser }) => {
  const { page: a } = await newRival(page);
  const { page: b } = await newRival(await newGuest(browser, '/'));
  await pairUp(a, b);

  await b.getByTestId('match-leave').click();
  await expect(b.getByRole('group', { name: 'Leave? This match will count as a loss.' })).toBeVisible();
  await screenshot(b, 'ranked-leaving');
  await b.getByTestId('leave-confirm').click();

  await expect(b).toHaveURL(/#\/ranked$/);
  await expect(b.getByTestId('ranked-rating')).toHaveText('984');
  await expect(a.getByRole('heading', { name: 'You won!' })).toBeVisible({ timeout: RESULTS_MS });
  await expect(a.getByTestId('ranked-change')).toHaveText('Rating 1,016 (+16)');
  await b.context().close();
});

test('has no result when Street View is down for one of the two', async ({ page, browser }) => {
  const { page: a, name: nameA } = await newRival(page);
  const { page: b, name: nameB } = await newRival(await newGuest(browser, '/'));
  // The sample view says that Google is out of reach for a panorama with such an ID.
  await b.route(`${process.env.API_URL}/rest/v1/rpc/**`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/"pano_id":\s*"[^"]+"/g, '"pano_id":"down-1"');
    await route.fulfill({ response, body });
  });
  await withRankedQueue(async () => {
    await findMatch(a);
    await expect(a.getByText(/seconds? so far/)).toBeVisible();
    await findMatch(b);
    for (const page of [a, b])
      await expect(page.getByRole('heading', { name: /^No result\. / })).toBeVisible();
  });

  for (const page of [a, b]) {
    await expect(page.getByTestId('ranked-change')).toHaveText('Rating 1,000 (no change)');
    await expect(page.getByText(/^\+\d+ XP$/)).toHaveCount(0);
    await expect(page.getByText('Winner', { exact: true })).toHaveCount(0);
  }
  await screenshot(a, 'ranked-void');
  await a.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(a.getByTestId('ranked-rating')).toHaveText('1,000');
  const names = await namesOnBoard(a);
  for (const name of [nameA, nameB]) expect(names).not.toContain(name);
  await b.unrouteAll({ behavior: 'ignoreErrors' });
  await b.context().close();
});

test('pairs nobody with a player whose tab has been closed', async ({ page, browser }) => {
  const { page: gone } = await newRival(await newGuest(browser, '/'));
  const { page: b } = await newRival(page);
  const { page: c } = await newRival(await newGuest(browser, '/'));
  await withRankedQueue(async () => {
    await findMatch(gone);
    await expect(gone.getByText(/seconds? so far/)).toBeVisible();
    await gone.context().close();
    await b.waitForTimeout(FORGOTTEN_MS);

    await findMatch(b);
    // Past the first time that the page asks again, which is when a waiting player is paired.
    await expect(b.getByText(/^[4-9] seconds so far$/)).toBeVisible({ timeout: 8_000 });
    await expect(b.getByTestId('ranked-cancel')).toBeVisible();

    await findMatch(c);
    await expectSameDuel(b, c);
  });
  await c.context().close();
});
