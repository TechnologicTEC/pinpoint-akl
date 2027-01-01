import { expect, test } from '@playwright/test';
import { LOCAL_GAME, playGame, screenshot } from './helpers';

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
  await expect(page.getByLabel('Map').locator('option')).toHaveCount(7);
  await expect(page.getByLabel('Map')).not.toContainText('Waiheke');
});
