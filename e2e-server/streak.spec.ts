import { expect, test } from '@playwright/test';
import { haversineM } from '../src/lib/geo';
import { answer, placePin, screenshot, SERVER_GAME } from './helpers';

const TOWNS = [
  { name: 'Papakura', lat: -37.0655, lng: 174.944 },
  { name: 'Albany', lat: -36.7275, lng: 174.697 },
];

test('ends a streak of one at the first wrong suburb', async ({ page }) => {
  await page.goto('/#/streak');
  await expect(page.getByText('Your best streak: 0')).toBeVisible();
  await expect(page.getByTestId('map-card-auckland')).toBeVisible();
  await expect(page.getByTestId('map-card-waiheke')).toHaveCount(0); // not online
  await screenshot(page, 'streak-start');
  await page.getByTestId('streak-start').click();

  await expect(page.getByTestId('hud-streak')).toHaveText('Streak 0');
  await expect(page).toHaveURL(SERVER_GAME);
  await placePin(page, await answer(page));
  await page.getByTestId('guess-button').click();
  await expect(page.getByTestId('streak-result')).toContainText('Yes, ');
  await expect(page.getByTestId('map-area')).toBeAttached();
  await screenshot(page, 'streak-right');
  await page.getByTestId('streak-next').click();

  await expect(page.getByTestId('hud-streak')).toHaveText('Streak 1');
  const street = await answer(page);
  const [far] = TOWNS.toSorted((a, b) => haversineM(street, b) - haversineM(street, a));
  await placePin(page, far);
  await page.getByTestId('guess-button').click();
  await expect(page.getByTestId('streak-result')).toContainText('No. That was ');
  await expect(page.getByTestId('streak-result')).toContainText(`Your pin is in ${far.name}.`);

  const summary = page.getByTestId('streak-summary');
  await expect(page.getByTestId('streak-final')).toHaveText(/^Final streak: ?1$/);
  await expect(page.getByTestId('streak-best')).toHaveText('That’s a new best streak.');
  await expect(summary).toContainText('+25 XP');
  await expect(summary).toContainText('New badge: First game');
  await screenshot(page, 'streak-ending');

  // The finished game can be opened again.
  await page.reload();
  await expect(page.getByTestId('streak-final')).toHaveText(/^Final streak: ?1$/);
  await expect(page.getByTestId('streak-best')).toHaveText('That’s your best streak so far.');
  await expect(summary).toContainText('+25 XP');
  await screenshot(page, 'streak-reloaded');

  await page.getByRole('link', { name: 'Change map' }).click();
  await expect(page.getByText('Your best streak: 1')).toBeVisible();
});
