import { expect, test, type Page } from '@playwright/test';
import {
  answer,
  chooseSetting,
  expectSoon,
  farFrom,
  guessInMatch,
  inResults,
  nameInLobby,
  newGuest,
  placePin,
  screenshot,
  startParty,
} from './helpers';

const RESULTS_MS = 12_000; // the 8 s that results stay up, and some over
const ROUND_MS = 20_000; // the 3 s lead-in, the 10 s round and 2 s of grace, and some over

const healthOf = (page: Page, name: string) =>
  page.getByTestId('health-bar').filter({ hasText: name }).getByRole('progressbar');

test('plays a duel to its end, with a round that one player lets run out', async ({
  page: a,
  browser,
}) => {
  test.setTimeout(120_000);

  const { link } = await startParty(a);
  const nameA = await nameInLobby(a);
  const b = await newGuest(browser, link);
  const nameB = await nameInLobby(b);
  await chooseSetting(a, 'Mode', 'duel');
  await chooseSetting(a, 'Round time', '10');
  await expectSoon(b.getByText('10 s', { exact: true })).toBeVisible();
  await a.getByTestId('lobby-start').click();

  for (const page of [a, b]) {
    await expectSoon(page.getByTestId('match-round')).toHaveText('Round 1');
    for (const name of [nameA, nameB])
      await expect(healthOf(page, name)).toHaveAttribute('aria-valuenow', '6000');
  }

  // Round 1. Only A guesses. A friend who comes by the link meanwhile looks on.
  await guessInMatch(a, await answer(a));
  await expectSoon(b.getByTestId('match-player').filter({ hasText: nameA })).toContainText(
    'has guessed',
  );
  const late = await newGuest(browser, link);
  await expect(late.getByTestId('match-round')).toHaveText('Round 1');
  await expect(late.getByText('You’re watching this round.', { exact: true })).toBeVisible();
  await expect(late.getByTestId('match-player')).toHaveCount(2);
  await expect(late.getByTestId('match-guess')).toHaveCount(0);
  await screenshot(b, 'duel-round');

  // Nothing on the server ends a round that runs out: a player's page has to say that time is up.
  for (const page of [a, b, late]) {
    await expect(page.getByTestId('match-results')).toBeVisible({ timeout: ROUND_MS });
    await expect(inResults(page, nameA)).toContainText('5,000 points');
    await expect(inResults(page, nameB)).toContainText('No guess');
    await expect(page.getByText(`${nameB} takes 5,000 damage`)).toBeVisible();
    await expect(healthOf(page, nameA)).toHaveAttribute('aria-valuenow', '6000');
    await expect(healthOf(page, nameB)).toHaveAttribute('aria-valuenow', '1000');
  }
  await screenshot(b, 'duel-results');

  // Round 2. A is right. B's pin is as wrong as can be and never confirmed: it counts when the time is
  // up, and costs the rest of B's health. The friend has seen enough.
  for (const page of [a, b, late]) {
    await expect(page.getByTestId('match-round')).toHaveText('Round 2', { timeout: RESULTS_MS });
    await expect(healthOf(page, nameB)).toHaveAttribute('aria-valuenow', '1000');
  }
  const street = await answer(a);
  await placePin(b, farFrom(street));
  await guessInMatch(a, street);
  await late.getByTestId('match-leave').click();
  await screenshot(late, 'duel-leaving');
  await late.getByTestId('leave-confirm').click();
  await expect(late).toHaveURL(/#\/party$/);
  for (const page of [a, b]) {
    await expect(page.getByTestId('match-results')).toBeVisible({ timeout: ROUND_MS });
    await expect(inResults(page, nameB)).toContainText(/\d km/);
    await expect(page.getByText(new RegExp(`^${nameB} takes [\\d,]+ damage$`))).toBeVisible();
    await expect(page.getByText(/^Final standings in \d$/)).toBeVisible();
  }
  await screenshot(a, 'duel-last-results');
  await expect(a.getByRole('heading', { name: 'You won!' })).toBeVisible({ timeout: RESULTS_MS });
  await expectSoon(b.getByRole('heading', { name: `${nameA} won` })).toBeVisible();
  await expect(a.getByText('+200 XP')).toBeVisible();
  await expect(b.getByText('+100 XP')).toBeVisible();
  await screenshot(a, 'duel-final');
  await screenshot(b, 'duel-final-lost');

  for (const [page, name, xp] of [
    [a, nameA, '200'],
    [b, nameB, '100'],
  ] as const) {
    await page.goto('/#/profile');
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    await expect(
      page.getByRole('term').filter({ hasText: /^XP$/ }).locator('xpath=following-sibling::dd'),
    ).toHaveText(xp);
  }
  await screenshot(a, 'duel-profile');
  await b.context().close();
  await late.context().close();
});
