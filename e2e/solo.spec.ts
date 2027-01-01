import { expect, test, type Page } from '@playwright/test';
import { getMap } from '../src/data/maps';
import type { LatLng } from '../src/lib/types';
import { latLngToFraction } from '../src/map/project';

const ROUNDS = 5;

async function screenshot(page: Page, name: string) {
  await page.screenshot({
    path: `e2e/screenshots/${test.info().project.name}-${name}.png`,
    animations: 'disabled', // finishes any transition first
  });
}

async function expectRound(page: Page, round: number) {
  await expect(page.getByTestId('hud-round')).toHaveText(`Round ${round} of ${ROUNDS}`);
}

async function playNow(page: Page) {
  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expectRound(page, 1);
}

/** Where the round on screen really is, which only the sample view gives away. */
async function answer(page: Page): Promise<LatLng> {
  const target = await page.getByTestId('mock-pano').getAttribute('data-target');
  return JSON.parse(target!) as LatLng;
}

/**
 * Puts the pin in the middle of the guess map, or on `place` on the All Auckland map. A phone
 * keeps the map in a sheet that has to be opened first.
 */
async function placePin(page: Page, place?: LatLng) {
  const touch = test.info().project.use.hasTouch;
  const map = page.getByTestId('mock-map');
  if (touch) await page.getByRole('button', { name: 'Open map' }).tap();
  else await map.hover(); // the map grows under the pointer
  await map.click({ trial: true }); // waits for it to stop moving

  let position: { x: number; y: number } | undefined;
  if (place) {
    const { x, y } = latLngToFraction(getMap('auckland')!.bounds, place);
    const box = (await map.boundingBox())!;
    position = { x: x * box.width, y: y * box.height };
  }
  if (touch) await map.tap({ position });
  else await map.click({ position });
  await expect(page.getByTestId('guess-pin')).toBeVisible();
}

async function guessAndContinue(page: Page) {
  await page.getByTestId('guess-button').click();
  await page.getByTestId('next-button').click();
}

test('plays five rounds from Play now to a final score', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('play-now')).toBeVisible();
  await screenshot(page, 'home');
  await page.getByTestId('play-now').click();

  for (let round = 1; round <= ROUNDS; round += 1) {
    await expectRound(page, round);
    // The first pin misses, so that a result shows its line. The rest go on the answer, which
    // keeps the total in the thousands wherever the rounds fall.
    await placePin(page, round === 1 ? undefined : await answer(page));
    if (round === 1) await screenshot(page, 'guessing');
    await page.getByTestId('guess-button').click();
    await expect(page.getByTestId('round-result')).toBeVisible();
    if (round === 1) await screenshot(page, 'result');
    await page.getByTestId('next-button').click();
  }

  const total = page.getByTestId('summary-total');
  await expect(total).toBeVisible();
  await expect(total).toHaveText(/\d{1,2},\d{3} ?\/ ?25,000/);
  await screenshot(page, 'summary');
});

test('starts a timed No moving game on the chosen map', async ({ page }) => {
  await page.goto('/#/play');
  await page.getByTestId('map-card-city-centre').click();
  await page.getByTestId('movement-nomove').click();
  await page.getByTestId('timer-select').selectOption('30');
  await screenshot(page, 'play-picker');
  await page.getByTestId('start-game').click();

  await expectRound(page, 1);
  await expect(page.getByRole('heading', { name: 'Solo game, City Centre' })).toBeAttached();
  await expect(page.getByTestId('hud-timer')).toBeVisible();
  await expect(page.getByTestId('return-to-start')).toHaveCount(0);
  await screenshot(page, 'guessing-timed');
});

test('comes back to the same round after a reload', async ({ page }) => {
  await playNow(page);
  for (let round = 1; round <= 2; round += 1) {
    await expectRound(page, round);
    await placePin(page);
    await guessAndContinue(page);
  }
  await expectRound(page, 3);

  await page.reload();

  await expectRound(page, 3);
  await screenshot(page, 'reloaded');
});

test('shows the Google terms and the data credits', async ({ page }) => {
  await page.goto('/#/about');

  await expect(
    page.getByRole('link', { name: 'Google Maps/Google Earth Additional Terms of Service' }),
  ).toHaveAttribute('href', 'https://maps.google.com/help/terms_maps.html');
  await expect(
    page.getByText(
      'Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)',
    ),
  ).toBeVisible();
  await expect(
    page.getByText('Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL'),
  ).toBeVisible();
  await screenshot(page, 'about');
});

test('leaves a game for the home page once confirmed', async ({ page }) => {
  await playNow(page);

  await page.getByTestId('leave-game').click();
  await screenshot(page, 'leave-question');
  await page.getByTestId('leave-confirm').click();

  await expect(page.getByTestId('play-now')).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
});

test('submits the guess with Space once the pin is placed', async ({ page }) => {
  await playNow(page);
  await placePin(page);

  await page.keyboard.press('Space');

  await expect(page.getByTestId('round-result')).toBeVisible();
  await screenshot(page, 'result-by-keyboard');
});

test(
  'keeps the Guess button on screen after a tap places the pin',
  { tag: '@phone' },
  async ({ page }) => {
    await playNow(page);

    await placePin(page);

    const guess = page.getByTestId('guess-button');
    await expect(guess).toBeEnabled();
    await expect(guess).toBeInViewport({ ratio: 1 });
    await screenshot(page, 'pin-placed');
  },
);

test('shows Start game without any scrolling', { tag: '@phone' }, async ({ page }) => {
  await page.goto('/#/play');
  await expect(page.getByTestId('map-card-auckland')).toBeVisible();

  await expect(page.getByTestId('start-game')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await screenshot(page, 'play-picker-top');
});

test('opens a page from a link at its top, and goes back to where it was', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('about-link').scrollIntoViewIfNeeded();
  const left = await page.evaluate(() => window.scrollY);
  expect(left).toBeGreaterThan(0);

  await page.getByTestId('about-link').click();
  const heading = page.getByRole('heading', { level: 1, name: 'About and credits' });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.goBack();
  await expect(page.getByTestId('play-now')).toBeAttached();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(left);
});

test('makes every control at least 44 px high', { tag: '@phone' }, async ({ page }) => {
  /** The controls on screen that are shorter than that. Links inside a sentence may be. */
  const short = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], select')]
        .filter((element) => element.checkVisibility({ visibilityProperty: true }))
        .filter((element) => !element.closest('[data-testid="about-page"]'))
        .map((element) => ({
          name: element.textContent,
          height: element.getBoundingClientRect().height,
        }))
        .filter(({ height }) => height < 44),
    );

  const pages = [
    ['/#/', 'play-now'],
    ['/#/play', 'start-game'],
    ['/#/about', 'about-page'],
    ['/#/nope', 'about-link'],
    ['/#/game/missing', 'game-error'],
  ];
  for (const [address, landmark] of pages) {
    await page.goto(address);
    await expect(page.getByTestId(landmark)).toBeVisible();
    expect(await short(), address).toEqual([]);
  }

  await playNow(page);
  expect(await short(), 'the game').toEqual([]);
});
