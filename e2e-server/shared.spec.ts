import { expect, test, type Page } from '@playwright/test';
import { expectRound, nickname, playGame, screenshot } from './helpers';

const resultRows = (page: Page) => page.getByTestId('results-board').locator('tbody tr');

test('compares two players on a challenge link', async ({ page: pageA, browser }) => {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  await pageA.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

  await pageA.goto('/#/play');
  await pageA.getByTestId('map-card-city-centre').click();
  await pageA.getByTestId('movement-nomove').click();
  await pageA.getByTestId('timer-select').selectOption('300');
  await pageA.getByTestId('challenge-create').click();

  await expect(pageA).toHaveURL(/#\/c\/\w{8}$/);
  await expect(pageA.getByRole('heading', { name: 'Set by you' })).toBeVisible();
  await expect(pageA.getByText('No one has finished it yet.')).toBeVisible();
  await pageA.getByTestId('challenge-copy').click();
  await expect(pageA.getByText('Link copied.')).toBeVisible();
  const link = await pageA.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(pageA.url());
  await screenshot(pageA, 'challenge-creator');
  const nameA = await nickname(pageA);

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await pageB.goto(link);
  await expect(pageB.getByRole('heading', { name: `Set by ${nameA}` })).toBeVisible();
  await expect(pageB.getByText('No moving', { exact: true })).toBeVisible();
  await expect(pageB.getByText('5 min', { exact: true })).toBeVisible();
  await expect(pageB.getByTestId('results-board')).toHaveCount(0);
  const nameB = await nickname(pageB);
  await pageB.getByTestId('challenge-play').click();
  await expect(pageB.getByTestId('hud-timer')).toBeVisible();
  await playGame(pageB, { mapSlug: 'city-centre', offBy: 0.005 });
  await pageB.getByTestId('summary-results').click();

  await expect(pageB).toHaveURL(link);
  await expect(resultRows(pageB)).toHaveCount(1);
  await expect(resultRows(pageB)).toContainText(nameB);
  await expect(pageB.getByTestId('challenge-play')).toHaveCount(0);

  await pageA.reload();
  await expect(resultRows(pageA)).toHaveCount(1);
  await pageA.getByTestId('challenge-play').click();
  await playGame(pageA, { mapSlug: 'city-centre' });
  await pageA.getByTestId('summary-results').click();

  await expect(pageA.getByText('You scored 25,000 out of 25,000.')).toBeVisible();
  for (const page of [pageA, pageB]) {
    await page.reload();
    const rows = resultRows(page);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(nameA);
    await expect(rows.nth(0).getByRole('cell').first()).toHaveText('1');
    await expect(rows.nth(0).getByRole('cell').last()).toHaveText('25,000');
    await expect(rows.nth(1)).toContainText(nameB);
    await expect(rows.nth(1).getByRole('cell').first()).toHaveText('2');
  }
  await pageB.getByTestId('results-board').scrollIntoViewIfNeeded();
  await screenshot(pageB, 'challenge-results');
  await contextB.close();
});

test('allows one go at the daily', async ({ page }) => {
  await page.goto('/#/daily');
  await expect(page.getByTestId('daily-play')).toBeVisible();
  await expect(page.getByText('Your daily streak: 0 days')).toBeVisible();
  await screenshot(page, 'daily');
  const me = await nickname(page);
  await page.getByTestId('daily-play').click();
  await expectRound(page, 1);
  await expect(page.getByTestId('hud-timer')).toBeVisible();
  await playGame(page);
  await page.getByTestId('summary-results').click();

  const expectPlayed = async () => {
    await expect(page.getByText('You scored 25,000 out of 25,000.')).toBeVisible();
    await expect(resultRows(page).filter({ hasText: me })).toContainText('25,000');
    await expect(page.getByTestId('daily-play')).toHaveCount(0);
  };
  // The page of the day it was for, not of whatever day it is by now.
  await expect(page).toHaveURL(/#\/c\/\w{8}$/);
  await expect(page.getByRole('heading', { name: /^The daily challenge for / })).toBeVisible();
  await expectPlayed();

  await page.goto('/#/daily');
  await expectPlayed();
  await expect(page.getByText('Your daily streak: 1 day', { exact: true })).toBeVisible();
  await page.reload();
  await expectPlayed();
  await screenshot(page, 'daily-played');
});

test('says so when a challenge link leads nowhere', async ({ page }) => {
  await page.goto('/#/c/nosuchon');
  await expect(page.getByRole('alert')).toContainText('doesn’t lead anywhere');
});
