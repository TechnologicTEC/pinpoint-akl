import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Run a command from the repository root, showing its output only when it fails. */
function run(command: string, args: string[]): void {
  try {
    execFileSync(command, args, {
      cwd: ROOT,
      env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1' },
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`${command} ${args.join(' ')} failed\n${stdout ?? ''}${stderr ?? ''}`, {
      cause: error,
    });
  }
}

/** Rebuild the database from the migrations once per run, so a changed migration is always applied. */
export default async function setup(): Promise<void> {
  run('node_modules/.bin/supabase', ['db', 'reset', '--local', '--yes']);
  const client = new pg.Client({ connectionString: process.env.DB_URL });
  await client.connect();
  try {
    await client.query(readFileSync(`${ROOT}/scripts/stack/bootstrap.sql`, 'utf8'));
  } finally {
    await client.end();
  }
  run(process.execPath, ['scripts/stack/wait-ready.mjs']);
}
