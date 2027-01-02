import { expect, test, type Page } from '@playwright/test';
import { admin } from '../server-tests/helpers';
import { nickname, playerOn, screenshot } from './helpers';

const AUTH = `${process.env.API_URL}/auth/v1`;

const keepButton = (page: Page) => page.getByTestId('account-keep');
const card = (page: Page) => page.getByTestId('account-card');

/** The server's own settings, but with Google set up, which it is not here. */
async function withGoogle(page: Page) {
  await page.route(`${AUTH}/settings`, async (route) => {
    const response = await route.fetch();
    const settings = (await response.json()) as { external: Record<string, unknown> };
    await route.fulfill({
      response,
      json: { ...settings, external: { ...settings.external, google: true } },
    });
  });
}

/** Leaves a note on the page's browser that its player has gone to Google, as the site does. */
async function leaveNote(page: Page, intent: 'link' | 'switch') {
  await page.evaluate(
    (note) => localStorage.setItem('pinpoint.google', note),
    JSON.stringify({ intent, at: Date.now() }),
  );
}

/** The player's profile, at an address with nothing of Google's left in it. */
async function expectProfileOf(page: Page, name: string) {
  await expect(page).toHaveURL('/#/profile');
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
}

test('offers nothing where Google is not set up', async ({ page }) => {
  const settings = page.waitForResponse(`${AUTH}/settings`);
  await page.goto('/#/profile');
  const answer = (await (await settings).json()) as { external: { google: boolean } };
  expect(answer.external.google).toBe(false);

  await expect(card(page)).toContainText('You’re playing as a guest');
  await expect(card(page).getByRole('button')).toHaveCount(0);
  await screenshot(page, 'account-guest');
});

test('says so when Google is set up and linking accounts is not', async ({ page }) => {
  await withGoogle(page);
  await page.goto('/#/profile');
  await expect(keepButton(page)).toHaveText('Keep my progress with Google');
  const name = await nickname(page);

  const refusal = page.waitForResponse((response) =>
    response.url().startsWith(`${AUTH}/user/identities/authorize`),
  );
  await keepButton(page).click();

  expect(await (await refusal).json()).toMatchObject({ code: 'manual_linking_disabled' });
  await expect(card(page).getByRole('alert')).toHaveText(
    'Saving progress with Google isn’t switched on for this site yet.',
  );
  await expectProfileOf(page, name);
  await screenshot(page, 'account-not-set-up');
});

test('comes back from a cancelled trip to Google as the same guest', async ({ page }) => {
  await page.goto('/');
  const name = await nickname(page);
  await leaveNote(page, 'link');

  await page.goto('/?error=access_denied&error_description=The+user+denied+access');

  await expectProfileOf(page, name);
  await expect(card(page)).toContainText('Google sign-in was cancelled. Your progress is still here.');
  await expect(card(page)).toContainText('You’re playing as a guest');
  await screenshot(page, 'account-cancelled');

  await page.reload(); // it is said once
  await expectProfileOf(page, name);
  await expect(card(page)).not.toContainText('cancelled');
});

test('offers a switch when the Google account has progress of its own', async ({ page }) => {
  await withGoogle(page);
  await page.goto('/');
  const name = await nickname(page);
  await leaveNote(page, 'link');

  await page.goto(
    '/?error=invalid_request&error_code=identity_already_exists&error_description=Already+linked',
  );

  await expectProfileOf(page, name);
  await expect(card(page)).toContainText('That Google account already has its own progress here.');
  await expect(page.getByTestId('account-switch')).toBeVisible();
  await screenshot(page, 'account-taken');
  await page.getByRole('button', { name: 'Stay here' }).click();
  await expect(page.getByTestId('account-switch')).toHaveCount(0);
  await expect(keepButton(page)).toBeVisible();
  await expectProfileOf(page, name);
});

test('keeps a guest’s progress by a trip to Google and back', async ({ page }) => {
  await withGoogle(page);
  await page.goto('/#/profile');
  await expect(keepButton(page)).toBeVisible();
  const name = await nickname(page);
  const uid = await playerOn(page);
  const session = await page.evaluate(
    () => localStorage.getItem(Object.keys(localStorage).find((key) => /^sb-.*-token$/.test(key))!)!,
  );
  const { origin } = new URL(page.url());

  // The test plays Google and the part of the server that talks to it, which links the account.
  await page.route(`${AUTH}/user/identities/authorize?**`, (route) =>
    route.fulfill({ json: { provider: 'google', url: `${origin}/?code=from-google` } }),
  );
  await page.route(`${AUTH}/token?grant_type=pkce`, async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ auth_code: 'from-google' });
    await admin.query('update auth.users set is_anonymous = false where id = $1', [uid]);
    await route.fulfill({ json: JSON.parse(session) });
  });
  await keepButton(page).click();

  await expect(card(page)).toContainText(
    'That worked: you can now open this account with Google on any device.',
  );
  await expect(card(page)).toContainText('Your progress is kept with Google.');
  await expect(keepButton(page)).toHaveCount(0);
  await expectProfileOf(page, name);
  await screenshot(page, 'account-kept');

  await page.getByTestId('account-sign-out').click();
  await expect(card(page)).toContainText('You’re playing as a guest');
  expect(await nickname(page)).not.toBe(name);
});
