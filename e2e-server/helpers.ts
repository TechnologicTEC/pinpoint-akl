import { expect, test, type Page } from '@playwright/test';
import { getMap } from '../src/data/maps';
import type { LatLng, PanoTarget } from '../src/lib/types';
import { latLngToFraction } from '../src/map/project';

export const ROUNDS = 5;

/** The address of a game on the server. One kept in the browser has a short id. */
export const SERVER_GAME = /#\/game\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const LOCAL_GAME = /#\/game\/[0-9A-Za-z]{10}$/;

/** The one-time code that makes a player the site's owner. One for each project, as it is used up. */
export const adminCode = (project: string) => `e2e-owner-${project}`;

export async function screenshot(page: Page, name: string) {
  await page.screenshot({
    path: `e2e/screenshots/${test.info().project.name}-server-${name}.png`,
    animations: 'disabled', // finishes any transition first
  });
}

/** The name the server has given this page's player. On a phone it is inside the closed menu. */
export async function nickname(page: Page): Promise<string> {
  return (await page.getByTestId('nav-profile').textContent())!;
}

export async function expectRound(page: Page, round: number) {
  await expect(page.getByTestId('hud-round')).toHaveText(`Round ${round} of ${ROUNDS}`);
}

/**
 * Where the street on screen really is, which only the sample view gives away. In a server game it
 * shows a panorama ID, and the ones the pool is filled with here hold the place.
 */
export async function answer(page: Page): Promise<LatLng> {
  const shown = await page.getByTestId('mock-pano').getAttribute('data-target');
  const target = JSON.parse(shown!) as PanoTarget;
  if (!('panoId' in target)) return target;
  const [lat, lng] = target.panoId.replace(/^mock-/, '').split(',').map(Number);
  return { lat, lng };
}

/**
 * Puts the pin on `place` of the map the game is on. A pixel of the All Auckland map is about 100 m,
 * and a browser rounds a click to whole pixels, so after a real click the pin is moved to the exact
 * spot by a made-up one.
 */
export async function placePin(page: Page, place: LatLng, mapSlug = 'auckland') {
  const touch = test.info().project.use.hasTouch;
  const map = page.getByTestId('mock-map');
  if (touch) await page.getByRole('button', { name: 'Open map' }).tap();
  else await map.hover(); // the map grows under the pointer
  await map.click({ trial: true }); // waits for it to stop moving
  if (touch) await map.tap();
  else await map.click();
  await expect(page.getByTestId('guess-pin')).toBeVisible();

  await map.evaluate(
    (element, { x, y }) => {
      const box = element.getBoundingClientRect();
      const click = new MouseEvent('click', { bubbles: true });
      Object.defineProperties(click, {
        clientX: { value: box.left + x * box.width },
        clientY: { value: box.top + y * box.height },
      });
      element.dispatchEvent(click);
    },
    latLngToFraction(getMap(mapSlug)!.bounds, place),
  );
}

/** Answers every round of the game on screen, each `offBy` degrees north of the place. */
export async function playGame(
  page: Page,
  { mapSlug, offBy = 0 }: { mapSlug?: string; offBy?: number } = {},
) {
  for (let round = 1; round <= ROUNDS; round += 1) {
    await expectRound(page, round);
    const { lat, lng } = await answer(page);
    await placePin(page, { lat: lat + offBy, lng }, mapSlug);
    await page.getByTestId('guess-button').click();
    await page.getByTestId('next-button').click();
  }
  await expect(page.getByTestId('summary-total')).toBeVisible();
}
