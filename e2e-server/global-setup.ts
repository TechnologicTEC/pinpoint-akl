import { createHash } from 'node:crypto';
import type { FullConfig } from '@playwright/test';
import { loadSuburbs, makeAdmin, seedPool } from '../server-tests/fixtures';
import resetDatabase from '../server-tests/globalSetup';
import { admin, closePools } from '../server-tests/helpers';
import { adminCode } from './helpers';

/**
 * Rebuild the database, so that no game or daily is left from another run, and fill the pool. Every
 * map is online but `waiheke`, which has 10 locations.
 */
export default async function setup({ projects }: FullConfig): Promise<void> {
  await resetDatabase();
  try {
    const uid = await makeAdmin();
    await loadSuburbs(uid);
    await seedPool(uid, { bySlug: { waiheke: 10 } });
    for (const { name } of projects)
      await admin.query(
        `insert into app.admin_claims (code_hash, expires_at) values ($1, now() + interval '1 day')`,
        [createHash('sha256').update(adminCode(name)).digest('hex')],
      );
  } finally {
    await closePools();
  }
}
