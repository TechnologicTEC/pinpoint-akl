import { expect, test } from '@playwright/test';
import { LOCAL_GAME, playGame, screenshot, SERVER_GAME } from './helpers';

test('plays a full game in the browser when the server is down', async ({ page }) => {
  await page.route(`${process.env.API_URL}/**`, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('offline-notice')).toBeVisible();
  await expect(page.getByTestId('nav-profile')).toHaveCount(0);
  await screenshot(page, 'offline-home');

  await page.getByTestId('play-now').click();
  await expect(page).toHaveURL(LOCAL_GAME);
  await playGame(page);

  await expect(page.getByTestId('summary-total')).toHaveText(/^25,000 ?\/ ?25,000$/);
  await expect(page.getByTestId('summary-xp')).toHaveCount(0);

  await page.goto('/#/daily');
  await expect(page.getByTestId('online-required')).toBeVisible();
  await screenshot(page, 'offline-daily');
});

test('goes online once the server answers again', async ({ page }) => {
  await page.route(`${process.env.API_URL}/**`, (route) => route.abort());
  await page.goto('/#/leaderboards');
  await expect(page.getByTestId('online-required')).toBeVisible();

  await page.unrouteAll();
  await page.getByTestId('online-required').getByRole('button', { name: 'Try again' }).click();

  await expect(page.getByLabel('Map')).toHaveValue('auckland');
  await expect(page.getByTestId('offline-notice')).toHaveCount(0);
});

test('says so when the server drops during a visit, and is back to normal once it answers', async ({
  page,
}) => {
  await page.goto('/#/play');
  const allAuckland = page.getByTestId('map-card-auckland');
  await expect(page.getByTestId('challenge-create')).toBeVisible();

  await page.route(`${process.env.API_URL}/**`, (route) => route.abort());
  await page.getByTestId('start-game').click();
  await expect(page).toHaveURL(LOCAL_GAME);
  await expect(page.getByTestId('hud-local')).toHaveText('Saved in this browser only');
  await screenshot(page, 'dropped-game');

  await page.goBack();
  const notice = page.getByTestId('offline-notice');
  await expect(notice).toBeVisible();
  await expect(allAuckland).toBeVisible();
  await expect(page.getByTestId('challenge-create')).toHaveCount(0);

  await page.unrouteAll();
  await notice.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByTestId('challenge-create')).toBeVisible();
  await expect(allAuckland).not.toContainText('Not on the leaderboards');
  await page.getByTestId('start-game').click();
  await expect(page).toHaveURL(SERVER_GAME);
  await expect(page.getByTestId('hud-local')).toHaveCount(0);
});

test('starts a game in the browser when the server takes requests and never answers', async ({
  page,
}) => {
  await page.route(`${process.env.API_URL}/**`, () => {});
  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expect(page).toHaveURL(LOCAL_GAME, { timeout: 12_000 });
  await page.goto('/#/play');
  await expect(page.getByTestId('offline-notice')).toBeVisible();
  await expect(page.getByTestId('start-game')).toBeEnabled();
});

test('keeps games on a map that is not online yet in the browser', async ({ page }) => {
  await page.goto('/#/play');
  const waiheke = page.getByTestId('map-card-waiheke');
  await expect(waiheke).toContainText('Not on the leaderboards yet. This game stays in this browser.');
  await expect(page.getByTestId('map-card-auckland')).not.toContainText('Not on the leaderboards');
  await expect(page.getByTestId('challenge-create')).toBeVisible();

  await waiheke.click();
  await expect(page.getByTestId('challenge-create')).toHaveCount(0);
  await screenshot(page, 'picker-local-map');
  await page.getByTestId('start-game').click();

  await expect(page).toHaveURL(LOCAL_GAME);
  await playGame(page, { mapSlug: 'waiheke' });
  await expect(page.getByTestId('summary-xp')).toHaveCount(0);

  await page.goto('/#/leaderboards');
  await expect(page.getByLabel('Map').locator('option')).toHaveCount(8);
  await expect(page.getByLabel('Map')).not.toContainText('Waiheke');
});
