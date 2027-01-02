import { expect, test, type Page } from '@playwright/test';
import { admin } from '../server-tests/helpers';
import { answer, expectRound, placePin, screenshot } from './helpers';

/** The suburb of the street on screen, or nothing for one in no suburb. */
async function suburbOnScreen(page: Page): Promise<{ id: string; name: string } | undefined> {
  const shown = await page.getByTestId('mock-pano').getAttribute('data-target');
  const { panoId } = JSON.parse(shown!) as { panoId: string };
  const { rows } = await admin.query<{ id: string; name: string }>(
    `select s.id, s.name from app.locations l
     join app.suburbs s on s.id = l.suburb_id where l.pano_id = $1`,
    [panoId],
  );
  return rows[0];
}

test('turns a suburb gold on the map and in the table after a perfect round there', async ({
  page,
}) => {
  await page.goto('/#/explore');
  await expect(page.getByTestId('explore-gold')).toHaveText('0');
  await expect(page.locator('[data-suburb]').first()).toBeAttached();
  await expect(page.locator('[data-medal]:not([data-medal="none"])')).toHaveCount(0);
  await screenshot(page, 'explore-new');

  await page.goto('/#/play');
  await page.getByTestId('map-card-city-centre').click();
  await page.getByTestId('start-game').click();
  await expectRound(page, 1);
  let suburb = await suburbOnScreen(page);
  // A few of the sample places are in the harbour.
  for (let round = 1; ; round += 1) {
    await placePin(page, await answer(page), 'city-centre');
    await page.getByTestId('guess-button').click();
    await expect(page.getByTestId('result-score')).toHaveText('5,000 points');
    if (suburb) break;
    await page.getByTestId('next-button').click();
    await expectRound(page, round + 1);
    suburb = await suburbOnScreen(page);
  }

  // The round counts at once, whether or not the game is finished.
  await page.goto('/#/explore');
  await expect(page.getByTestId('explore-gold')).toHaveText('1');
  await expect(page.getByText(/^1 of \d+ suburbs found$/)).toBeVisible();
  await expect(page.locator(`[data-suburb="${suburb.id}"]`)).toHaveAttribute('data-medal', 'gold');
  await expect(page.locator('[data-medal="gold"]')).toHaveCount(1);

  await page.getByLabel('Show', { exact: true }).selectOption('gold');
  const row = page.getByRole('row').filter({ has: page.getByRole('button') });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole('rowheader')).toContainText(suburb.name);
  await expect(row.getByRole('cell').first()).toContainText('Gold');
  await expect(row.getByRole('cell').last()).toHaveText('5,000');
  await row.getByRole('button', { name: suburb.name, exact: true }).click();
  await expect(page.getByTestId('explore-suburb')).toHaveText(`${suburb.name}: best 5,000, gold.`);
  await screenshot(page, 'explore-gold');
});

test('walks back along a street with Z, and to a marked spot with C', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expectRound(page, 1);
  const street = page.getByTestId('mock-pano');
  const walkOn = () => page.getByTestId('mock-walk').click();
  await expect(street).toHaveAttribute('data-step', '0');

  await walkOn();
  await expect(street).toHaveAttribute('data-step', '1');
  await walkOn();
  await expect(street).toHaveAttribute('data-step', '2');
  await page.keyboard.press('z');
  await expect(street).toHaveAttribute('data-step', '1');

  await page.keyboard.press('c');
  await expect(page.getByTestId('mark-spot')).toHaveAccessibleName('Back to your mark');
  await expect(street).toHaveAttribute('data-step', '1');
  await walkOn();
  await expect(street).toHaveAttribute('data-step', '2');
  await screenshot(page, 'marked-spot');
  await page.keyboard.press('c');
  await expect(street).toHaveAttribute('data-step', '1');
  await expect(page.getByTestId('mark-spot')).toHaveAccessibleName('Mark this spot');
});
