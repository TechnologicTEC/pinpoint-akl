import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { expect } from 'vitest';

const DB_URL = process.env.DB_URL;
if (!DB_URL) throw new Error('DB_URL is not set: run these tests with `npm run test:server`.');

/** Connects as `postgres`, the role migrations run as. For arranging data and looking inside. */
export const admin = new pg.Pool({ connectionString: DB_URL, max: 4 });

/** Connects as `authenticator`, the role the API logs in as before it takes on a player's role. */
const api = new pg.Pool({
  connectionString: DB_URL.replace('postgres:postgres@', 'authenticator:postgres@'),
  max: 8,
});

export async function closePools(): Promise<void> {
  await Promise.all([admin.end(), api.end()]);
}

/** Add a user as an anonymous sign-in would, and return the id. */
export async function newUser(): Promise<string> {
  const id = randomUUID();
  await admin.query('select test_support.create_user($1)', [id]);
  return id;
}

/** Run `fn` in one transaction with the role and JWT claims set, as the API does per request. */
async function asRole<T>(
  role: 'anon' | 'authenticated',
  claims: Record<string, unknown>,
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await api.connect();
  try {
    await client.query('begin');
    await client.query(
      `select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`,
      [role, JSON.stringify({ role, ...claims })],
    );
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

/** Run `fn` as the signed-in player `uid`. */
export function asUser<T>(uid: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  return asRole('authenticated', { sub: uid, aud: 'authenticated', is_anonymous: true }, fn);
}

/** Run `fn` as a visitor who is not signed in. */
export function asAnon<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  return asRole('anon', {}, fn);
}

/**
 * Call `public.<fn>` with named arguments, as the player `uid` or as `anon` for null, and return
 * its value. Objects and arrays are sent as JSON.
 */
export async function rpc<T>(
  uid: string | null,
  fn: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const names = Object.keys(args);
  const values = Object.values(args).map((value) =>
    typeof value === 'object' && value !== null ? JSON.stringify(value) : value,
  );
  const call = `public.${fn}(${names.map((name, i) => `${name} => $${i + 1}`).join(', ')})`;
  const run = async (c: pg.PoolClient): Promise<T> =>
    (await c.query<{ value: T }>(`select ${call} as value`, values)).rows[0].value;
  return uid === null ? asAnon(run) : asUser(uid, run);
}

/** The error message of an `rpc` call that must fail. Throws if the call succeeds. */
export async function rpcError(
  uid: string | null,
  fn: string,
  args: Record<string, unknown> = {},
): Promise<string> {
  let value: unknown;
  try {
    value = await rpc(uid, fn, args);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${fn} succeeded with ${JSON.stringify(value)}, expected it to fail`);
}

/** Run `calls` while `lockSql` holds a lock that they all need, so that they truly overlap. */
export async function overlap<T>(
  lockSql: string,
  params: unknown[],
  calls: (() => Promise<T>)[],
): Promise<PromiseSettledResult<T>[]> {
  const holder = await admin.connect();
  let results: Promise<PromiseSettledResult<T>[]>;
  try {
    await holder.query('begin');
    await holder.query(lockSql, params);
    results = Promise.allSettled(calls.map((call) => call()));
    await expect
      .poll(async () => {
        const { rows } = await admin.query<{ waiting: number }>(
          `select count(*)::int as waiting from pg_stat_activity
           where usename = 'authenticator' and wait_event_type = 'Lock'`,
        );
        return rows[0].waiting;
      })
      .toBe(calls.length);
  } finally {
    await holder.query('rollback');
    holder.release();
  }
  return results;
}
