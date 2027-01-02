import { expect, test, type Page } from '@playwright/test';
import { getMap } from '../src/data/maps';
import type { LatLng } from '../src/lib/types';
import {
  clickPlace,
  expectRound,
  expectSoon,
  inLobby,
  nameInLobby,
  newGuest,
  nickname,
  playGame,
  screenshot,
  SERVER_GAME,
} from './helpers';

// On the isthmus, about 600 m apart. The sample Street View has nothing where the sixth decimal of the
// latitude is 0, and something everywhere else.
const PLACES: LatLng[] = [
  { lat: -36.900001, lng: 174.75 },
  { lat: -36.895001, lng: 174.754 },
  { lat: -36.890001, lng: 174.75 },
  { lat: -36.885001, lng: 174.754 },
  { lat: -36.880001, lng: 174.75 },
];
const NOWHERE: LatLng = { lat: -36.87, lng: 174.752 };

const mapCard = (page: Page, name: string) => page.getByTestId('map-card').filter({ hasText: name });

const pickSpot = (page: Page, at: LatLng) =>
  clickPlace(page.getByTestId('mock-editor-map'), getMap('auckland')!.bounds, at);

test('makes a map that others find, like and play, and may still finish once it is deleted', async ({
  page: a,
  browser,
}) => {
  test.setTimeout(150_000);
  const name = `Ridge to ridge ${test.info().project.name} ${Date.now() % 1_000_000}`;

  await a.goto('/#/maps');
  const nameA = await nickname(a);
  await a.getByTestId('map-new').click();
  await a.getByTestId('map-name').fill(name);
  await a.getByTestId('map-description').fill('Five corners on the way up.');
  await a.getByRole('button', { name: 'Create map' }).click();
  await expect(a).toHaveURL(/#\/maps\/\w+\/edit$/);
  const slug = a.url().split('/').at(-2)!;

  await pickSpot(a, NOWHERE);
  await expect(a.getByRole('alert')).toHaveText(
    'No Street View within 25 m of that spot. Try closer to a road.',
  );
  await expect(a.getByTestId('editor-place')).toHaveCount(0);
  await expect(a.getByTestId('map-publish')).toBeDisabled();
  for (const [index, place] of PLACES.entries()) {
    await pickSpot(a, place);
    await expect(a.getByTestId('editor-place')).toHaveCount(index + 1);
    // One at a time: the map takes no click while a spot is being added.
    await expect(a.getByTestId('editor-draft')).toHaveCount(0);
  }
  await screenshot(a, 'map-editor');
  await a.getByTestId('map-publish').click();
  await expect(a.getByText('New badge: Map maker.')).toBeVisible();
  await expect(a.getByTestId('map-unpublish')).toBeVisible();
  await screenshot(a, 'map-published');

  const b = await newGuest(browser, '/#/maps');
  await b.getByTestId('maps-new').click();
  const card = mapCard(b, name);
  await expect(card).toContainText(`by ${nameA}`);
  await expect(card).toContainText('5 places');
  await expect(card).toContainText('Not played yet');
  await card.getByTestId('map-like').click();
  await expect(card.getByTestId('map-like')).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toContainText('1 like');
  await card.scrollIntoViewIfNeeded();
  await screenshot(b, 'maps-newest');
  await card.getByRole('link', { name: `Play ${name}` }).click();
  await expect(b.getByTestId(`map-card-${slug}`)).toHaveAttribute('aria-pressed', 'true');
  await b.getByTestId('start-game').click();
  await expectRound(b, 1);
  await expect(b).toHaveURL(SERVER_GAME);
  await playGame(b, { mapSlug: slug });
  await expect(b.getByTestId('summary-total')).toHaveText(/^25,000 ?\/ ?25,000$/);
  await expect(b.getByTestId('summary-xp')).toHaveText('+250 XP');
  // Whoever makes a map knows its answers, so a game on one gives no medal and no badge for a score.
  await expect(b.getByTestId('summary-badge')).toHaveText(['New badge: First game']);
  await expect(b.getByTestId('summary-medals')).toHaveCount(0);

  await a.goto('/#/maps?sort=mine');
  await expect(mapCard(a, name)).toContainText('Played by 1 player');
  await expect(mapCard(a, name)).toContainText('1 like');
  await expect(mapCard(a, name).getByTestId('map-like')).toHaveCount(0);

  await mapCard(a, name).getByRole('button', { name: `Play in a party on ${name}` }).click();
  await expect(a).toHaveURL(/#\/party\/[A-HJ-NP-Z2-9]{6}$/);
  await nameInLobby(a);
  await expect(a.getByLabel('Map', { exact: true })).toHaveValue(slug);
  await b.goto(a.url());
  const nameB = await nameInLobby(b);
  await expectSoon(inLobby(a, nameB)).toContainText('online');
  await expect(b.getByRole('definition').filter({ hasText: name })).toBeVisible();
  await screenshot(b, 'party-on-a-map');

  // B is in the middle of a game on it as it goes.
  await b.goto(`/#/play?map=${slug}`);
  await b.getByTestId('start-game').click();
  await expectRound(b, 1);
  await a.goto(`/#/maps/${slug}/edit`);
  await a.getByRole('button', { name: 'Delete map' }).click();
  await screenshot(a, 'map-deleting');
  await a.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(a).toHaveURL(/#\/maps\?sort=mine$/);
  await expect(a.getByText('You haven’t made a map yet.')).toBeVisible();

  await playGame(b, { mapSlug: slug });
  await expect(b.getByTestId('summary-total')).toHaveText(/^25,000 ?\/ ?25,000$/);
  await b.goto(`/#/play?map=${slug}`);
  await expect(b.getByText(/^That map can’t be played any more\./)).toBeVisible();
  await b.context().close();
});
