import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { admin } from '../server-tests/helpers';
import { getMap } from '../src/data/maps';
import type { Bounds, LatLng, PanoTarget } from '../src/lib/types';
import { latLngToFraction } from '../src/map/project';

export const ROUNDS = 5;

/**
 * For what a broadcast brings. A party also asks the server for news every 5 s, so what shows within
 * 2 s, time after time, has come over its private channel.
 */
export const expectSoon = expect.configure({ timeout: 2_000 });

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

/** Who this page's player is on the server. The page has to show the site's header. */
export async function playerOn(page: Page): Promise<string> {
  const { rows } = await admin.query<{ id: string }>('select id from app.profiles where nickname = $1', [
    await nickname(page),
  ]);
  return rows[0].id;
}

/**
 * Has the ranked queue to itself while `run` runs. Tests run side by side on one server, and would
 * otherwise be paired with each other's players.
 */
export async function withRankedQueue<T>(run: () => Promise<T>): Promise<T> {
  const holder = await admin.connect();
  try {
    await holder.query(`select pg_advisory_lock(hashtext('e2e-ranked'))`);
    return await run();
  } finally {
    holder.release(true); // the lock goes with the connection
  }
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

/** What a map shows. The server works it out for a community map, from its places. */
async function boundsOf(mapSlug: string): Promise<Bounds> {
  const official = getMap(mapSlug);
  if (official) return official.bounds;
  const { rows } = await admin.query<Bounds>(
    'select south, west, north, east from app.maps where slug = $1',
    [mapSlug],
  );
  return rows[0];
}

/**
 * Clicks the exact spot of `place` on a sample map that shows `bounds`. A pixel of the All Auckland map
 * is about 100 m, and a browser rounds a real click to whole pixels, so this one is made up.
 */
export async function clickPlace(map: Locator, bounds: Bounds, place: LatLng) {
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
    latLngToFraction(bounds, place),
  );
}

/** Puts the pin on `place` of the map the game is on: a real click, and then one on the exact spot. */
export async function placePin(page: Page, place: LatLng, mapSlug = 'auckland') {
  const touch = test.info().project.use.hasTouch;
  const map = page.getByTestId('mock-map');
  if (touch) await page.getByRole('button', { name: 'Open map' }).tap();
  else await map.hover(); // the map grows under the pointer
  await map.click({ trial: true }); // waits for it to stop moving
  if (touch) await map.tap();
  else await map.click();
  await expect(page.getByTestId('guess-pin')).toBeVisible();

  await clickPlace(map, await boundsOf(mapSlug), place);
}

/**
 * Answers every round of the game on screen, or only those from `from` on, each `offBy` degrees north of
 * the place.
 */
export async function playGame(
  page: Page,
  { mapSlug, offBy = 0, from = 1 }: { mapSlug?: string; offBy?: number; from?: number } = {},
) {
  for (let round = from; round <= ROUNDS; round += 1) {
    await expectRound(page, round);
    const { lat, lng } = await answer(page);
    await placePin(page, { lat: lat + offBy, lng }, mapSlug);
    await page.getByTestId('guess-button').click();
    await page.getByTestId('next-button').click();
  }
  await expect(page.getByTestId('summary-total')).toBeVisible();
}

/** A new guest, in a browser of their own, at `address`. */
export async function newGuest(browser: Browser, address: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(address);
  return page;
}

/** Starts a party, and gives its code and its invite link. */
export async function startParty(page: Page): Promise<{ code: string; link: string }> {
  await page.goto('/#/party');
  await page.getByTestId('party-create').click();
  await expect(page).toHaveURL(/#\/party\/[A-HJ-NP-Z2-9]{6}$/);
  const link = await page.getByLabel('Invite link').inputValue();
  return { code: link.slice(-6), link };
}

/** A player's row in the lobby. */
export function inLobby(page: Page, name: string): Locator {
  return page.getByTestId('lobby-player').filter({ has: page.getByText(name, { exact: true }) });
}

/** The page's own player, once the lobby has heard from its channel that they are there. */
export async function nameInLobby(page: Page): Promise<string> {
  const me = page.getByTestId('lobby-player').filter({ hasText: '(you)' });
  await expect(me.getByText('online', { exact: true })).toBeAttached();
  return (await me.locator('.font-extrabold').textContent())!;
}

/**
 * Changes one of the lobby's settings, and waits for the server to have taken it and for the lobby to
 * be ready for the next thing: it does one at a time, and ignores a press of Start until then.
 */
export async function chooseSetting(page: Page, setting: string, choice: string) {
  const saved = page.waitForResponse(/\/rpc\/update_lobby$/);
  await page.getByLabel(setting, { exact: true }).selectOption(choice);
  expect((await saved).ok()).toBe(true);
  await expect(page.getByTestId('lobby-start')).not.toHaveAttribute('aria-disabled');
}

/** A player's row in the results of a round. */
export function inResults(page: Page, name: string): Locator {
  return page.getByTestId('match-result-row').filter({ hasText: name });
}

/** As far from `place` as the All Auckland map goes, where a guess scores next to nothing. */
export function farFrom({ lat, lng }: LatLng): LatLng {
  const { south, north, west, east } = getMap('auckland')!.bounds;
  return {
    lat: lat > (south + north) / 2 ? south : north,
    lng: lng > (west + east) / 2 ? west : east,
  };
}

/** Pins a place in the match on screen, and makes that the guess. */
export async function guessInMatch(page: Page, place: LatLng) {
  await placePin(page, place);
  await page.getByTestId('match-guess').click();
}
