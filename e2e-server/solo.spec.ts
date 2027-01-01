import { expect, test } from '@playwright/test';
import {
  answer,
  expectRound,
  nickname,
  placePin,
  playGame,
  screenshot,
  SERVER_GAME,
} from './helpers';

test('saves a perfect game to the leaderboards and the profile', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expectRound(page, 1);
  await expect(page).toHaveURL(SERVER_GAME);
  const gameHash = new URL(page.url()).hash;

  await playGame(page);

  await expect(page.getByTestId('summary-total')).toHaveText(/^25,000 ?\/ ?25,000$/);
  await expect(page.getByTestId('summary-xp')).toHaveText('+250 XP');
  await expect(page.getByTestId('summary-badge')).toHaveText([
    'New badge: First game',
    'New badge: Bullseye',
    'New badge: Twenty thousand',
  ]);
  await screenshot(page, 'summary');

  await page.goto('/#/leaderboards');
  const board = page.getByTestId('leaderboard');
  const me = await nickname(page);
  const row = board.getByRole('row').filter({ has: page.getByRole('link', { name: me }) });
  await expect(row).toContainText('25,000');
  await expect(row).toContainText('You');
  await screenshot(page, 'leaderboards');

  await page.goto('/#/profile');
  await expect(page.getByRole('heading', { level: 2, name: me })).toBeVisible();
  await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Earned /)).toHaveCount(3);
  const game = page.getByTestId('game-list').getByRole('listitem');
  await expect(game).toHaveCount(1);
  await expect(game).toContainText('Classic – All Auckland');
  await expect(game).toContainText('25,000 points');
  await expect(game.getByRole('link', { name: 'Summary' })).toHaveAttribute('href', gameHash);
  await screenshot(page, 'profile');
  await page.getByTestId('game-list').scrollIntoViewIfNeeded();
  await screenshot(page, 'profile-games');
});

test('comes back to the same round after a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expectRound(page, 1);
  await placePin(page, await answer(page));
  await page.getByTestId('guess-button').click();
  await page.getByTestId('next-button').click();
  await expectRound(page, 2);
  await expect(page).toHaveURL(SERVER_GAME);
  const street = await answer(page);

  await page.reload();

  await expectRound(page, 2);
  await expect(page.getByTestId('hud-score')).toContainText('5,000');
  expect(await answer(page)).toEqual(street);
});

test('does not open a game that belongs to another browser', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expect(page).toHaveURL(SERVER_GAME);

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(page.url());

  await expect(otherPage.getByTestId('game-error')).toContainText(
    'That game belongs to another player or browser',
  );
  await screenshot(otherPage, 'not-your-game');
  await other.close();
});

test('keeps a new nickname', async ({ page }) => {
  await page.goto('/#/profile');
  // 20 characters at most, and no one else's.
  const name = `Tūī ${test.info().project.name} ${Date.now() % 1_000_000}`;
  await page.getByTestId('nickname-input').fill(name);
  await page.getByTestId('nickname-save').click();
  await expect(page.getByText('Nickname saved.')).toBeVisible();

  await page.reload();

  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  expect(await nickname(page)).toBe(name);
});
