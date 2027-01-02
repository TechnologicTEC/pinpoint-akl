import { expect, test, type Locator, type Page } from '@playwright/test';
import { addPlace, askFriend, befriend, lineOfPlaces } from '../server-tests/fixtures';
import { admin, newUser, rpc } from '../server-tests/helpers';
import {
  answerOf,
  guess,
  joinAll,
  makeLobby,
  offset,
  S90,
  startMatch,
  type State,
} from '../server-tests/party';
import { haversineM } from '../src/lib/geo';
import type { LatLng } from '../src/lib/types';
import {
  answer,
  expectRound,
  farFrom,
  guessInMatch,
  nameInLobby,
  newGuest,
  placePin,
  playerOn,
  playGame,
  withRankedQueue,
} from './helpers';
import { expectFocusKept, tabAndPress, tabAndType, tabTo } from './keyboard';
import { checkScreen, PHONES, WIDE } from './screenCheck';

const RESULTS_MS = 12_000; // the 8 s that results stay up, and some over
const CENTRE: LatLng = { lat: -36.9, lng: 174.75 };
const TOWNS = [
  { lat: -37.0655, lng: 174.944 },
  { lat: -36.7275, lng: 174.697 },
];

let named = 0;
/** A name as long as any can be, in one piece, that nobody else has. */
function longName(): string {
  named += 1;
  const number = `${test.info().workerIndex}${Date.now() % 1_000_000}${named}`;
  return `Waimatemate${number}`.padEnd(20, 'w').slice(0, 20);
}

async function rename(uid: string) {
  await rpc(uid, 'set_nickname', { p_nickname: longName() });
}

async function newPlayer(): Promise<string> {
  const uid = await newUser();
  await rename(uid);
  return uid;
}

/** Plays a whole game for `uid`, every pin right, on the map or the challenge. */
async function playFor(uid: string, { map, challenge }: { map?: string; challenge?: string }) {
  const { game_id } = await rpc<{ game_id: string }>(uid, 'start_game', {
    p_map_slug: map ?? null,
    p_settings: map ? { movement: 'move', time_limit_s: null, rounds: 5 } : null,
    p_challenge_slug: challenge ?? null,
  });
  for (let round = 1; round <= 5; round += 1) {
    const { target } = await rpc<{ target: { pano_id: string } }>(uid, 'get_round', {
      p_game_id: game_id,
    });
    const [lat, lng] = target.pano_id.replace('mock-', '').split(',').map(Number);
    await rpc(uid, 'submit_guess', {
      p_game_id: game_id,
      p_round_no: round,
      p_lat: lat,
      p_lng: lng,
    });
  }
}

/** A map of `uid` with a name and a description as long as any can be. */
async function longMap(uid: string, places: number, publish: boolean): Promise<string> {
  const { slug } = await rpc<{ slug: string }>(uid, 'create_map', {
    p_name: 'Taumarere, Whangaparāoa & the long walks',
    p_description:
      'Every corner between the harbour and the hills, picked out on foot over a summer of wet ' +
      'afternoons and a few dry ones, and still not done.',
  });
  for (const at of lineOfPlaces(CENTRE, places, 60)) await addPlace(uid, slug, at);
  if (publish) await rpc(uid, 'publish_map', { p_slug: slug, p_published: true });
  return slug;
}

/**
 * The page's player, with something on every page: a long name, medals, scores, maps, friends and a
 * challenge that others have played.
 */
async function veteran(page: Page) {
  await page.goto('/');
  const uid = await playerOn(page);
  await rename(uid);
  await admin.query('update app.profiles set is_admin = true where id = $1', [uid]);
  await playFor(uid, { map: 'city-centre' });
  await playFor(uid, { map: 'auckland' });

  const [friend, other, asking, asked] = await Promise.all([1, 2, 3, 4].map(newPlayer));
  await befriend(uid, friend);
  await befriend(other, uid);
  await askFriend(asking, uid);
  await askFriend(uid, asked);

  const { slug: challenge } = await rpc<{ slug: string }>(uid, 'create_challenge', {
    p_map_slug: 'city-centre',
    p_settings: { movement: 'nomove', time_limit_s: 300, rounds: 5 },
  });
  for (const player of [uid, friend, other]) await playFor(player, { challenge });

  const draft = await longMap(uid, 40, false);
  await longMap(uid, 5, true);
  const map = await longMap(friend, 5, true);
  await page.reload();
  return { uid, friend, challenge, draft, map };
}

/** A lobby with `count` players in it, the page's own the host, and the page on it. */
async function fullLobby(page: Page, count: number, mode: string) {
  await page.goto('/');
  const host = await playerOn(page);
  await rename(host);
  const others = await Promise.all(Array.from({ length: count - 1 }, newPlayer));
  const settings = { ...S90, rounds: 1 };
  const { lobby } = await makeLobby(host, { mode, map: 'auckland', settings });
  await joinAll(lobby.code, others);
  await page.goto(`/#/party/${lobby.code}`);
  await expect(page.getByTestId('lobby-player')).toHaveCount(count);
  return { host, others, lobbyId: lobby.id };
}

/** Everyone but the first guesses on the round, each further off than the one before. */
async function othersGuess(others: string[], state: State, apartM: number) {
  for (const [index, player] of others.entries())
    await guess(player, state, offset(answerOf(state), (index + 1) * apartM));
}

/**
 * The player's own row is in sight as the results come up. They are up for 8 s, which is not long to
 * go looking for it.
 */
async function expectOwnRow(page: Page) {
  const mine = page.getByTestId('match-result-row').filter({ hasText: '(you)' });
  await expect(mine).toBeInViewport({ ratio: 1 });
  const [row, footer] = [
    (await mine.boundingBox())!,
    (await page.getByTestId('roadside-footer').boundingBox())!,
  ];
  expect(row.y + row.height, 'above the footer').toBeLessThanOrEqual(footer.y);
}

const SETS = [
  { title: 'on a phone', tag: '@phone', sizes: PHONES },
  { title: 'on a wide screen', tag: undefined, sizes: WIDE },
];

for (const { title, tag, sizes } of SETS) {
  test.describe(`every screen ${title}`, { tag }, () => {
    test.beforeEach(({ isMobile }) => {
      test.skip(isMobile !== (sizes === PHONES), 'The other project’s sizes.');
      test.setTimeout(180_000);
    });
    const check = (page: Page, name: string, within?: string) =>
      checkScreen(page, name, sizes, within);

    test('the pages', async ({ page }) => {
      const { uid, friend, challenge, draft, map } = await veteran(page);

      const visit = async (name: string, path: string, arrived: () => Promise<unknown>) => {
        await page.goto(`/#${path}`);
        await arrived();
        await check(page, name);
      };
      const heading = (name: string | RegExp) => () =>
        expect(page.getByRole('heading', { name }).first()).toBeVisible();
      const seen = (testId: string) => () => expect(page.getByTestId(testId).first()).toBeVisible();

      await visit('home', '/', seen('play-now'));
      await visit('play', '/play', seen('challenge-create'));
      await visit('play-map', `/play?map=${map}`, () =>
        expect(page.getByRole('group', { name: 'Community map' })).toBeVisible(),
      );
      await visit('daily', '/daily', seen('daily-play'));
      await visit('challenge', `/c/${challenge}`, seen('results-board'));
      await visit('streak', '/streak', seen('map-card-auckland'));
      await visit('party-home', '/party', seen('party-create'));
      for (const tab of ['plays', 'likes', 'new', 'mine'])
        await visit(`maps-${tab}`, `/maps?sort=${tab}`, seen('map-card'));
      await visit('map-new', '/maps/new', seen('map-name'));
      await visit('map-edit', `/maps/${draft}/edit`, heading('40 places'));
      await page.getByRole('button', { name: /^3\. / }).click();
      await page.getByTestId('map-see-street').click();
      await expect(page.getByTestId('mock-pano')).toBeVisible();
      await check(page, 'map-edit-street');
      await visit('explore', '/explore', () =>
        expect(page.getByRole('button', { name: /Zoom in/ })).toBeVisible(),
      );
      await visit('friends', '/friends', heading('Sent requests'));
      await visit('leaderboards', '/leaderboards?map=city-centre', seen('leaderboard'));
      await visit('profile', '/profile', seen('game-list'));
      await visit('profile-other', `/profile/${friend}`, heading('Badges'));
      await visit('pool', '/admin/pool', seen('pool-start'));
      await visit('about', '/about', seen('about-page'));
      await visit('not-found', '/nowhere', heading('Page not found'));
      await visit('unknown-party', '/party/ZZZZZZ', () =>
        expect(page.getByRole('alert')).toBeVisible(),
      );

      // An invitation comes in under the header.
      const { lobby } = await makeLobby(friend);
      await rpc(friend, 'friend_invite', { p_player_id: uid });
      await visit('invited', '/', seen('inbox-notice'));
      await rpc(friend, 'leave_lobby', { p_lobby_id: lobby.id });

      if (sizes === PHONES) {
        await page.getByRole('button', { name: 'Menu' }).click();
        await check(page, 'menu', 'header');
      }
    });

    test('a solo game', async ({ page }) => {
      await page.goto('/#/play');
      await page.getByTestId('map-card-city-centre').click();
      await page.getByTestId('timer-select').selectOption('300');
      await page.getByTestId('start-game').click();
      await expectRound(page, 1);
      await check(page, 'solo-round');
      await placePin(page, await answer(page), 'city-centre');
      // On a phone the map is over the street.
      await check(page, 'solo-pinned', sizes === PHONES ? '[aria-label="Your guess"]' : undefined);
      await page.getByTestId('guess-button').click();
      await expect(page.getByTestId('round-result')).toBeVisible();
      await check(page, 'solo-result');
      await page.getByTestId('next-button').click();
      await playGame(page, { mapSlug: 'city-centre', from: 2 });
      await expect(page.getByTestId('summary-badge')).toHaveCount(3);
      await expect(page.getByTestId('summary-medals')).toBeVisible();
      await check(page, 'solo-summary');
    });

    test('a streak', async ({ page }) => {
      await page.goto('/#/streak');
      await page.getByTestId('streak-start').click();
      await expect(page.getByTestId('hud-streak')).toHaveText('Streak 0');
      await check(page, 'streak-round');
      await placePin(page, await answer(page));
      await page.getByTestId('guess-button').click();
      await expect(page.getByTestId('streak-result')).toContainText('Yes, ');
      await check(page, 'streak-answer');
      await page.getByTestId('streak-next').click();
      await expect(page.getByTestId('hud-streak')).toHaveText('Streak 1');
      const street = await answer(page);
      const [far] = TOWNS.toSorted((a, b) => haversineM(street, b) - haversineM(street, a));
      await placePin(page, far);
      await page.getByTestId('guess-button').click();
      await expect(page.getByTestId('streak-summary')).toContainText('New badge');
      await check(page, 'streak-ending');
    });

    test('a party of ten', async ({ page }) => {
      const { host, others, lobbyId } = await fullLobby(page, 10, 'classic');
      await check(page, 'lobby');
      await page.getByTestId('lobby-start').click();
      await expect(page.getByTestId('match-round')).toHaveText('Round 1 of 1');
      await check(page, 'match-round');

      const state = await rpc<State>(host, 'get_lobby_state', { p_lobby_id: lobbyId });
      await othersGuess(others, state, 900);
      await guessInMatch(page, answerOf(state));
      await expect(page.getByTestId('match-result-row')).toHaveCount(10);
      await check(page, 'match-results');
      await expect(page.getByTestId('match-final')).toBeVisible({ timeout: RESULTS_MS });
      await check(page, 'match-final');
    });

    test('the last of ten sees their own result, then the standings from the top', async ({
      page,
    }) => {
      const { host, others, lobbyId } = await fullLobby(page, 10, 'classic');
      await nameInLobby(page);
      const state = await startMatch(host, lobbyId);
      await expect(page.getByTestId('match-round')).toHaveText('Round 1 of 1');
      await othersGuess(others, state, 900);
      await page.setViewportSize(sizes[0]);
      await guessInMatch(page, farFrom(answerOf(state)));
      await expect(page.getByTestId('match-result-row')).toHaveCount(10);
      await expect(page.getByTestId('match-result-row').last()).toContainText('(you)');
      await expectOwnRow(page);
      await expect(page.getByTestId('match-final')).toBeVisible({ timeout: RESULTS_MS });
      await expect(
        page.getByRole('region', { name: 'Final standings' }).getByRole('heading'),
      ).toBeInViewport({ ratio: 1 });
    });

    test('the party modes with more to show', async ({ page }) => {
      for (const [mode, count] of [
        ['survival', 10],
        ['team_duel', 6],
      ] as const) {
        const { host, others, lobbyId } = await fullLobby(page, count, mode);
        await check(page, `lobby-${mode}`);
        const state = await startMatch(host, lobbyId);
        await expect(page.getByTestId('match-round')).toHaveText('Round 1');
        await othersGuess(others.slice(1), state, 9_000);
        await expect(page.getByTestId('match-player').getByText('has guessed')).toHaveCount(
          count - 2,
        );
        await check(page, `match-round-${mode}`);
        await guess(others[0], state, answerOf(state));
        await page.setViewportSize(sizes[0]);
        await guessInMatch(page, farFrom(answerOf(state)));
        await expect(page.getByTestId('match-result-row')).toHaveCount(count);
        await expectOwnRow(page);
        await check(page, `match-results-${mode}`);
      }
    });

    test('a ranked duel', async ({ page }) => {
      await page.goto('/#/ranked');
      await expect(page.getByTestId('ranked-find')).toBeVisible();
      const me = await playerOn(page);
      await rename(me);
      const rival = await newPlayer();
      await check(page, 'ranked-idle');
      await withRankedQueue(async () => {
        await page.getByTestId('ranked-find').click();
        await expect(page.getByText(/seconds? so far/)).toBeVisible();
        await check(page, 'ranked-waiting');
        await rpc(rival, 'ranked_enqueue');
        await expect(page.getByTestId('match-round')).toHaveText('Round 1');
      });
      const { rows } = await admin.query<{ id: string; code: string }>(
        `select l.id, l.code from app.lobbies l
         join app.lobby_players p on p.lobby_id = l.id where p.player_id = $1`,
        [me],
      );
      const [{ id, code }] = rows;
      const state = await rpc<State>(rival, 'join_lobby', { p_code: code });
      await guess(rival, state, farFrom(answerOf(state)));
      await expect(page.getByText(/guessed first/)).toBeVisible();
      await check(page, 'ranked-round');
      await page.setViewportSize(sizes[0]);
      await guessInMatch(page, answerOf(state));
      await expect(page.getByTestId('match-results')).toBeVisible();
      await expectOwnRow(page);
      await check(page, 'ranked-results');
      await rpc(rival, 'leave_lobby', { p_lobby_id: id });
      await expect(page.getByTestId('ranked-change')).toBeVisible({ timeout: RESULTS_MS });
      await check(page, 'ranked-final');
      await page.goto('/#/ranked');
      await expect(page.getByTestId('ranked-board')).toContainText('You');
      await check(page, 'ranked-board');
    });

    test('the site without its server', async ({ page }) => {
      await page.route(`${process.env.API_URL}/**`, (route) => route.abort());
      await page.goto('/');
      await expect(page.getByTestId('offline-notice')).toBeVisible();
      await check(page, 'offline-home');
      await page.goto('/#/play');
      await expect(page.getByTestId('map-card-auckland')).toBeVisible();
      await check(page, 'offline-play');
      for (const path of [
        'daily',
        'c/abcd2345',
        'streak',
        'party',
        'party/ABCDEF',
        'ranked',
        'maps',
        'maps/new',
        'maps/abcd2345/edit',
        'explore',
        'friends',
        'leaderboards',
        'profile',
        'admin/pool',
      ]) {
        await page.goto(`/#/${path}`);
        await expect(page.getByTestId('online-required')).toBeVisible();
        await check(page, `offline-${path.replaceAll('/', '-')}`);
      }
      await page.goto('/#/game/00000000-0000-4000-8000-000000000000');
      await expect(page.getByTestId('game-error')).toBeVisible();
      await check(page, 'offline-game');
    });
  });
}

/** The names and roles that Chromium gives a screen reader, which Playwright's own locators do not ask. */
async function treeOf(page: Page) {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  return nodes
    .filter(({ ignored }) => !ignored)
    .map(({ role, name }) => `${role?.value} ${name?.value}`);
}

/** Whether two things on the page lie over each other. */
async function overlap(one: Locator, other: Locator): Promise<boolean> {
  const [a, b] = [(await one.boundingBox())!, (await other.boundingBox())!];
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

test('the settings keep their name where their box is not drawn', { tag: '@phone' }, async ({
  page,
}) => {
  await page.goto('/#/play');
  await expect(page.getByTestId('start-game')).toBeEnabled();
  for (const size of PHONES) {
    await page.setViewportSize(size);
    expect(await treeOf(page)).toContain('region Settings');
  }
});

test('four players fit across a phone, one of them away', { tag: '@phone' }, async ({ page }) => {
  const { host, lobbyId } = await fullLobby(page, 4, 'classic');
  await startMatch(host, lobbyId);
  const strip = page.getByRole('list', { name: 'Players' });
  await expect(strip.getByText('away')).toHaveCount(3);
  for (const size of PHONES) {
    await page.setViewportSize(size);
    const { scrollWidth, clientWidth } = await strip.evaluate((list) => ({
      scrollWidth: list.scrollWidth,
      clientWidth: list.clientWidth,
    }));
    expect(scrollWidth, `at ${size.width}`).toBeLessThanOrEqual(clientWidth);
  }
});

test('the map grows beside what a duel has to say, not over it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'On a phone it is a sheet over the street.');
  for (const size of [
    { width: 1280, height: 800 },
    { width: 800, height: 700 },
  ]) {
    await page.setViewportSize(size);
    const { host, others, lobbyId } = await fullLobby(page, 2, 'duel');
    const state = await startMatch(host, lobbyId);
    await guess(others[0], state, offset(answerOf(state), 5_000));
    const notice = page.getByText(/guessed first/);
    await expect(notice).toBeVisible();

    const panel = page.getByRole('region', { name: 'Your guess' });
    const before = (await panel.boundingBox())!.width;
    await page.getByTestId('mock-map').hover();
    await page.getByTestId('mock-map').click({ trial: true }); // waits for it to stop moving
    expect((await panel.boundingBox())!.width).toBeGreaterThan(before);
    for (const shown of [
      notice,
      page.getByTestId('health-bar').first(),
      page.getByTestId('health-bar').last(),
      page.getByTestId('match-player').first(),
      page.getByTestId('match-player').last(),
      page.getByTestId('match-clock'),
      page.getByTestId('match-leave'),
    ])
      expect(await overlap(panel, shown), `${shown} at ${size.width}`).toBe(false);
    await rpc(host, 'leave_lobby', { p_lobby_id: lobbyId });
  }
});

test.describe('from the keyboard', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'A phone has no keys.');
    test.setTimeout(120_000);
  });

  /** Moves the pin on the sample map that has the focus to about `place`, with the arrow keys. */
  async function pinByKeys(page: Page, map: string) {
    await tabTo(page, page.getByTestId('mock-map'));
    for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowUp']) await page.keyboard.press(key);
    await expect(page.getByTestId('guess-pin')).toBeVisible();
    await tabAndPress(page, page.getByTestId(map));
  }

  test('a solo game', async ({ page }) => {
    await page.goto('/');
    await tabAndPress(page, page.getByTestId('play-now'));
    for (let round = 1; round <= 5; round += 1) {
      await expectRound(page, round);
      await expectFocusKept(page);
      await pinByKeys(page, 'guess-button');
      await expect(page.getByTestId('round-result')).toBeVisible();
      await expectFocusKept(page);
      await tabAndPress(page, page.getByTestId('next-button'));
    }
    await expect(page.getByTestId('summary-total')).toBeVisible();
    await expectFocusKept(page);
    await tabAndPress(page, page.getByTestId('change-map'));
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('a duel with a friend', async ({ page, browser }) => {
    await page.goto('/');
    await tabAndPress(page, page.getByRole('link', { name: 'Party', exact: true }));
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await tabAndPress(page, page.getByTestId('party-create'));
    await expect(page.getByTestId('lobby-player')).toHaveCount(1);
    await expectFocusKept(page);
    const friend = await newGuest(browser, page.url());
    await expect(page.getByTestId('lobby-player')).toHaveCount(2);

    const mode = page.getByLabel('Mode', { exact: true });
    await tabTo(page, mode);
    const saved = page.waitForResponse(/\/rpc\/update_lobby$/);
    await page.keyboard.type('Duel');
    await saved;
    await expect(mode).toHaveValue('duel');
    await tabAndPress(page, page.getByTestId('lobby-start'));
    await expect(page.getByTestId('match-round')).toHaveText('Round 1');
    await expectFocusKept(page);

    await guessInMatch(friend, farFrom(await answer(friend)));
    await pinByKeys(page, 'match-guess');
    await expect(page.getByTestId('match-results')).toBeVisible();
    await expectFocusKept(page);
    await expect(page.getByTestId('match-round')).toHaveText('Round 2', { timeout: RESULTS_MS });
    await expectFocusKept(page);

    await tabAndPress(page, page.getByTestId('match-leave'));
    await expectFocusKept(page);
    await tabAndPress(page, page.getByTestId('leave-confirm'));
    await expect(page).toHaveURL(/#\/party$/);
    await expectFocusKept(page);
    await expect(friend.getByRole('heading', { name: 'You won!' })).toBeVisible({
      timeout: RESULTS_MS,
    });
    await friend.context().close();
  });

  test('a map of one’s own', async ({ page }) => {
    await page.goto('/');
    await tabAndPress(page, page.getByRole('link', { name: 'Maps', exact: true }));
    await expect(page.getByRole('heading', { level: 1, name: 'Maps' })).toBeFocused();
    await tabAndPress(page, page.getByTestId('map-new'));
    await expect(page.getByRole('heading', { level: 1, name: 'New map' })).toBeFocused();
    await tabAndType(page, page.getByTestId('map-name'), 'Made without a mouse');
    await tabAndPress(page, page.getByRole('button', { name: 'Create map' }));
    await expect(page.getByRole('heading', { level: 1, name: 'Edit map' })).toBeVisible();
    await expectFocusKept(page);

    const map = page.getByTestId('mock-editor-map');
    await tabTo(page, map);
    for (let place = 1; place <= 5; place += 1) {
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('heading', { name: place === 1 ? '1 place' : `${place} places` }),
      ).toBeVisible();
      await expect(map).toBeFocused();
    }
    await tabAndPress(page, page.getByRole('button', { name: /^2\. / }));
    await tabAndPress(page, page.getByTestId('map-see-street'));
    await expect(page.getByRole('heading', { name: /^The street / })).toBeFocused();
    await tabAndPress(page, page.getByTestId('map-publish'));
    await expect(page.getByTestId('map-unpublish')).toBeVisible();
    await expectFocusKept(page);
  });

  test('a friend added and invited', async ({ page, browser }) => {
    await page.goto('/');
    const friend = await newGuest(browser, '/');
    const friendName = (await friend.getByTestId('nav-profile').textContent())!;
    const name = (await page.getByTestId('nav-profile').textContent())!;

    await tabAndPress(page, page.getByRole('link', { name: 'Friends', exact: true }));
    await expect(page.getByRole('heading', { level: 1, name: 'Friends' })).toBeFocused();
    await tabAndType(page, page.getByTestId('friend-name'), friendName);
    await page.keyboard.press('Enter');
    await expect(page.getByText(`Request sent to ${friendName}.`)).toBeVisible();
    await expectFocusKept(page);

    // Without a friend yet, a player hears of the request with the next page they open.
    await tabAndPress(friend, friend.getByRole('link', { name: 'Daily', exact: true }));
    await tabAndPress(friend, friend.getByRole('link', { name: /friend request/ }));
    await tabAndPress(friend, friend.getByRole('button', { name: `Accept ${name}` }));
    await expect(friend.getByText(`You and ${name} are now friends.`)).toBeAttached();
    await expectFocusKept(friend);

    await tabAndPress(page, page.getByRole('link', { name: 'Party', exact: true }));
    await tabAndPress(page, page.getByTestId('party-create'));
    await tabAndPress(page, page.getByTestId('invite-friend'));
    await expect(page.getByText(`Invited ${friendName}.`)).toBeAttached();
    await expectFocusKept(page);

    await tabAndPress(friend, friend.getByTestId('inbox-notice').getByRole('link', { name: 'Join' }));
    await expect(friend.getByTestId('lobby-player')).toHaveCount(2);
    await expectFocusKept(friend);
    await friend.context().close();
  });
});

test('nothing moves for long when a player asks for less motion', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  /** The longest that a change to the element, or to anything in it or around it, can take. */
  const longest = (testId: string) =>
    page
      .getByTestId(testId)
      .first()
      .evaluate((element) => {
        const ms = (times: string) =>
          Math.max(...times.split(',').map((time) => parseFloat(time) * (/ms$/.test(time) ? 1 : 1000)));
        const around: Element[] = [...element.querySelectorAll('*')];
        for (let box: Element | null = element; box; box = box.parentElement) around.push(box);
        return Math.max(
          ...around.map((each) => {
            const { transitionDuration, transitionDelay } = getComputedStyle(each);
            return ms(transitionDuration) + ms(transitionDelay);
          }),
        );
      });

  await page.goto('/');
  await page.getByTestId('play-now').click();
  await expectRound(page, 1);
  expect(await longest('mock-map')).toBeLessThanOrEqual(10);
  await placePin(page, farFrom(await answer(page)));
  await page.getByTestId('guess-button').click();
  await expect(page.getByTestId('round-result').locator('svg path').first()).toBeAttached();
  expect(await longest('round-result')).toBeLessThanOrEqual(10); // the sign's arrow is in it

  await page.goto('/');
  const { host, lobbyId } = await fullLobby(page, 2, 'duel');
  await startMatch(host, lobbyId);
  await expect(page.getByTestId('health-bar')).toHaveCount(2);
  expect(await longest('health-bar')).toBeLessThanOrEqual(10);
});
