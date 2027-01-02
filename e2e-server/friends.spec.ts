import { expect, test, type Page } from '@playwright/test';
import { rpc } from '../server-tests/helpers';
import {
  expectSoon,
  nameInLobby,
  newGuest,
  nickname,
  playerOn,
  screenshot,
  startParty,
} from './helpers';

/** Asks for a friend by name, on the page that is for it. */
async function ask(page: Page, name: string) {
  await page.goto('/#/friends');
  await page.getByTestId('friend-name').fill(name);
  await page.getByTestId('friend-send').click();
  await expect(page.getByText(`Request sent to ${name}.`)).toBeVisible();
}

const section = (page: Page, name: string) => page.getByRole('region', { name });

test('makes friends by name, and brings one to a party', async ({ page: a, browser }) => {
  test.setTimeout(60_000);
  await a.goto('/');
  const b = await newGuest(browser, '/');
  const c = await newGuest(browser, '/');
  const nameA = await nickname(a);
  const nameC = await nickname(c);
  // With a macron on a capital, which has to go with the rest.
  const nameB = `Ōrākei ${test.info().project.name} ${Date.now() % 100_000}`;
  await rpc(await playerOn(b), 'set_nickname', { p_nickname: nameB });

  await ask(a, nameB.toLowerCase());
  await ask(c, nameB);
  await expect(section(a, 'Sent requests')).toContainText(nameB);

  // With no friend yet, B hears of it with the next page.
  await b.goto('/#/daily');
  await b.getByRole('link', { name: '2 friend requests' }).click();
  await expect(b).toHaveURL(/#\/friends$/);
  await screenshot(b, 'friend-requests');
  await b.getByRole('button', { name: `Accept ${nameA}` }).click();
  await expect(section(b, 'Your friends')).toContainText(nameA);
  await expect(b.getByRole('link', { name: '1 friend request', exact: true })).toBeVisible();
  await b.getByRole('button', { name: `Decline ${nameC}` }).click();
  await expect(section(b, 'Requests to you')).toContainText('Nothing waiting.');
  await expect(section(b, 'Your friends')).not.toContainText(nameC);
  await expect(b.getByRole('link', { name: /friend requests?$/ })).toHaveCount(0);
  await screenshot(b, 'friends');

  // Nobody is told that they were turned down.
  await c.reload();
  await expect(section(c, 'Sent requests')).toContainText(nameB);
  await expect(section(c, 'Your friends')).toContainText('No friends yet.');

  await b.goto('/#/leaderboards');
  await expect(b.getByRole('heading', { level: 1, name: 'Leaderboards' })).toBeVisible();
  const { link } = await startParty(a);
  await nameInLobby(a);
  await a.getByRole('button', { name: `Invite ${nameB}` }).click();
  await expectSoon(b.getByTestId('inbox-notice')).toContainText(
    `${nameA} invited you to a party: Live Classic on All Auckland.`,
  );
  await expect(a.getByRole('button', { name: `Invited ${nameB}` })).toBeVisible();
  await screenshot(a, 'friend-invited');
  await screenshot(b, 'friend-invitation');

  await b.getByTestId('inbox-notice').getByRole('link', { name: 'Join' }).click();
  await expect(b).toHaveURL(link);
  await expect(b.getByTestId('lobby-player')).toHaveCount(2);
  await expectSoon(a.getByTestId('lobby-player')).toHaveCount(2);
  await expect(a.getByText('Your friends are all here.')).toBeVisible();

  // The invitation has done its work.
  await b.goto('/#/daily');
  await expect(b.getByTestId('daily-play')).toBeVisible();
  await expect(b.getByTestId('inbox-notice')).toHaveCount(0);
  await b.context().close();
  await c.context().close();
});
