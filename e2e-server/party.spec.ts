import { expect, test, type Page } from '@playwright/test';
import { MODE_RULES } from '../src/features/party/modeText';
import {
  answer,
  chooseSetting,
  expectSoon,
  farFrom,
  guessInMatch,
  inLobby,
  inResults,
  nameInLobby,
  newGuest,
  screenshot,
  startParty,
} from './helpers';

const RESULTS_MS = 12_000; // the 8 s that results stay up, and some over

/** The seconds on a match's clock, which says 0:59 or, in the last ten, just 9. */
async function secondsOnClock(page: Page): Promise<number> {
  const shown = (await page.getByTestId('match-clock').textContent())!;
  return shown.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

test('plays Last One Standing with three friends, from the invitation back to the lobby', async ({
  page: a,
  browser,
}) => {
  test.setTimeout(120_000);

  // Each is listening before the next comes in.
  const { code, link } = await startParty(a);
  const nameA = await nameInLobby(a);
  const b = await newGuest(browser, '/#/party');
  await b.getByTestId('party-code').fill(code.toLowerCase());
  await b.getByTestId('party-join').click();
  await expect(b).toHaveURL(link);
  await expectSoon(a.getByTestId('lobby-player')).toHaveCount(2);
  const nameB = await nameInLobby(b);
  await expectSoon(inLobby(a, nameB)).toContainText('online');
  const c = await newGuest(browser, link);
  await expect(c.getByTestId('lobby-player')).toHaveCount(3);
  for (const page of [a, b]) await expectSoon(page.getByTestId('lobby-player')).toHaveCount(3);
  const nameC = await nameInLobby(c);
  for (const page of [a, b, c]) {
    for (const name of [nameA, nameB, nameC])
      await expectSoon(inLobby(page, name)).toContainText('online');
    await expect(inLobby(page, nameA)).toContainText('Host');
  }

  await b.getByTestId('lobby-ready').click();
  for (const page of [a, c])
    await expectSoon(inLobby(page, nameB).getByText('Ready', { exact: true })).toBeVisible();
  await expect(b.getByText(MODE_RULES.classic)).toBeVisible();
  await chooseSetting(a, 'Mode', 'last_standing');
  for (const page of [b, c]) {
    await expectSoon(page.getByText(MODE_RULES.last_standing)).toBeVisible();
    await expect(page.getByText(`Waiting for ${nameA} to start`)).toBeVisible();
  }
  await screenshot(a, 'party-lobby-host');
  await screenshot(b, 'party-lobby-guest');

  // Round 1. Everyone has guessed long before the minute is up, so nobody waits for the clock.
  await a.getByTestId('lobby-start').click();
  for (const page of [a, b, c]) {
    await expectSoon(page.getByTestId('match-round')).toHaveText('Round 1');
    await expect(page.getByText('3 players left')).toBeVisible();
    await expect(page.getByTestId('match-player')).toHaveCount(3);
  }
  const first = await answer(a);
  for (const page of [b, c]) expect(await answer(page)).toEqual(first);
  await screenshot(a, 'party-round');
  await guessInMatch(a, first);
  await guessInMatch(b, first);
  for (const name of [nameA, nameB])
    await expectSoon(c.getByTestId('match-player').filter({ hasText: name })).toContainText(
      'has guessed',
    );
  expect(await secondsOnClock(c)).toBeGreaterThan(20);
  await guessInMatch(c, farFrom(first));
  for (const page of [a, b, c]) {
    await expectSoon(page.getByTestId('match-results')).toBeVisible();
    await expect(page.getByTestId('match-result-row')).toHaveCount(3);
    await expect(inResults(page, nameA)).toContainText('5,000 points');
    await expect(page.getByTestId('match-result-row').last()).toContainText(nameC);
    await expect(page.getByTestId('match-results').getByText(`${nameC} is out.`)).toBeVisible();
    await expect(page.getByTestId('result-guess')).toHaveCount(3);
  }
  await screenshot(a, 'party-results');

  // Round 2. C watches, and B comes back to it by loading the page again.
  for (const page of [a, b, c])
    await expect(page.getByTestId('match-round')).toHaveText('Round 2', { timeout: RESULTS_MS });
  await expect(c.getByText('You’re out. Watching the rest.')).toBeVisible();
  await expect(c.getByTestId('match-guess')).toBeHidden();
  const second = await answer(c);
  await screenshot(c, 'party-watching');
  await guessInMatch(b, { lat: second.lat + 0.05, lng: second.lng });
  const waiting = b.getByRole('button', { name: 'Waiting for the others…' });
  await expect(waiting).toBeVisible();
  await expect(b.getByRole('button', { name: /map$/ })).toBeHidden();
  const pinned = await b.getByTestId('guess-pin').getAttribute('style');
  const shownBefore = await secondsOnClock(b);
  const reloadedAt = Date.now();
  await b.reload();
  await expect(b.getByTestId('match-round')).toHaveText('Round 2');
  const gone = (Date.now() - reloadedAt) / 1000;
  expect(Math.abs(shownBefore - gone - (await secondsOnClock(b)))).toBeLessThan(2);
  expect(await answer(b)).toEqual(second);
  await expect(waiting).toBeVisible();
  await expect(b.getByTestId('guess-pin')).toHaveAttribute('style', pinned!);
  await expect(b.getByTestId('match-player').filter({ hasText: nameB })).toContainText('5,000');
  await screenshot(b, 'party-reloaded');

  // The guess that leaves one player in decides the match. The round shows its results all the same.
  await guessInMatch(a, second);
  for (const page of [a, b, c]) {
    await expectSoon(page.getByTestId('match-results').getByText(`${nameB} is out.`)).toBeVisible();
    await expect(page.getByText(/^Final standings in \d$/)).toBeVisible();
    await expect(page.getByTestId('match-result-row')).toHaveCount(2);
  }
  await screenshot(a, 'party-last-results');
  for (const page of [a, b, c]) {
    const places = page.getByTestId('match-final').getByRole('listitem');
    await expect(places).toHaveCount(3, { timeout: RESULTS_MS });
    await expect(places.nth(0)).toContainText(nameA);
    await expect(places.nth(0)).toContainText('Winner');
    await expect(places.nth(1)).toContainText(nameB);
    await expect(places.nth(2)).toContainText(nameC);
  }
  await expect(a.getByRole('heading', { name: 'You won!' })).toBeVisible();
  for (const page of [b, c])
    await expect(page.getByRole('heading', { name: `${nameA} won` })).toBeVisible();

  // A word from B, and the way back.
  await b.getByTestId('reaction-gg').click();
  await expectSoon(a.getByTestId('reactions')).toHaveText(`${nameB}: GG`);
  await screenshot(a, 'party-final');
  await a.getByTestId('match-rematch').click();
  for (const page of [a, b, c]) {
    await expectSoon(page.getByRole('heading', { name: 'Players' })).toBeVisible();
    await expect(page.getByTestId('lobby-player')).toHaveCount(3);
    await expect(inLobby(page, nameB)).toContainText('Not ready');
  }
  await screenshot(b, 'party-lobby-again');

  // Closing the page is not leaving: C stays in the party, away.
  await c.context().close();
  await expect(inLobby(a, nameC)).toContainText('away');
  await b.context().close();
});

test('says so when no party has the code', async ({ page }) => {
  await page.goto('/#/party/ZZZZZZ');
  await expect(page.getByRole('alert')).toContainText('No party has that code.');
  await expect(page.getByRole('link', { name: 'Start or join a party' })).toBeVisible();
  await screenshot(page, 'party-unknown');
});
