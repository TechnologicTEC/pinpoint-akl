import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { adminCode, screenshot } from './helpers';

// 40 places on the North Shore. The made-up check finds nothing where the sixth decimal is 0.
const POINTS = Array.from({ length: 40 }, (_, i) => [
  Number((-36.79 + Math.floor(i / 8) * 0.01 + (i % 10) * 1e-6).toFixed(6)),
  Number((174.72 + (i % 8) * 0.008).toFixed(6)),
]);
const FOUND = POINTS.filter((_, i) => i % 10 !== 0).length;

const ISLET = 'nz-sal:5634'; // David Rocks, out in the gulf: no location is near it

let db: pg.Client;

// The candidates of the pool file are numbered from 1, for the desktop and the phone alike. So these
// tests take turns, and each begins with no candidate checked and one suburb still to load. The
// locations stay, as another test may be playing one.
test.beforeEach(async () => {
  test.setTimeout(90_000); // the wait for the other one counts
  db = new pg.Client({ connectionString: process.env.DB_URL });
  await db.connect();
  await db.query(`select pg_advisory_lock(hashtext('e2e-pool'))`);
  await db.query('update app.locations set ext_id = null');
  await db.query('delete from app.suburbs where id = $1', [ISLET]);
});

test.afterEach(async () => {
  await db.end(); // lets go of the lock
});

async function verifiedOn(page: Page, mapSlug: string): Promise<number> {
  const cell = page.getByTestId(`pool-map-${mapSlug}`).getByRole('cell').first();
  return Number((await cell.textContent())!.replaceAll(',', ''));
}

test('lets the owner in with a code, loads the suburbs and checks the pool', async ({ page }) => {
  await page.route('**/data/candidates.json', (route) =>
    route.fulfill({ json: { release: 'test', points: POINTS } }),
  );
  await page.goto('/#/admin/pool');
  const code = page.getByTestId('admin-code');
  const claim = page.getByRole('button', { name: 'Claim' });
  await expect(page.getByTestId('pool-start')).toHaveCount(0);
  await code.fill('not the code');
  await claim.click();
  await expect(page.getByRole('alert')).toContainText('That code isn’t right');
  await screenshot(page, 'pool-claim');

  await code.fill(adminCode(test.info().project.name));
  await claim.click();

  await expect(page.getByTestId('pool-suburbs')).toHaveText('283 of 284');
  await expect(page.getByTestId('pool-start')).toBeDisabled();
  await page.getByRole('button', { name: 'Load suburbs' }).click();
  await expect(page.getByTestId('pool-suburbs')).toHaveText('284 of 284');
  await expect(page.getByTestId('pool-start')).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const before = await verifiedOn(page, 'north-shore');
  await expect(page.getByTestId('pool-checked')).toHaveText('0 of 40');
  await screenshot(page, 'pool-ready');
  await page.getByTestId('pool-start').click();

  await expect(page.getByText('Finished. Every candidate has been checked.')).toBeVisible();
  await expect(page.getByTestId('pool-checked')).toHaveText('40 of 40');
  expect(await verifiedOn(page, 'north-shore')).toBe(before + FOUND);
  await screenshot(page, 'pool-finished');

  // The same from the server, which still knows the owner.
  await page.reload();
  await expect(page.getByTestId('pool-checked')).toHaveText('40 of 40');
  expect(await verifiedOn(page, 'north-shore')).toBe(before + FOUND);
});
