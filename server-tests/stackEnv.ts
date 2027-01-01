import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];

type StackEnv = { API_URL: string; ANON_KEY: string; DB_URL: string };

/** Fails unless every address is on this computer: the tests empty the database they run on. */
export function checkStackEnv(env: Record<string, string | undefined>): StackEnv {
  const read = (name: keyof StackEnv): string => {
    const value = env[name];
    if (!value) throw new Error(`.env.stack has no ${name}.`);
    return value;
  };
  const readLocal = (name: keyof StackEnv): string => {
    const value = read(name);
    const { hostname, searchParams } = new URL(value);
    // A connection string can also name its host in the query, which then wins.
    if (!LOCAL_HOSTS.includes(hostname) || searchParams.has('host'))
      throw new Error(
        `${name} is not a stack on this computer. If it is set in your shell, unset it.`,
      );
    return value;
  };
  return { API_URL: readLocal('API_URL'), ANON_KEY: read('ANON_KEY'), DB_URL: readLocal('DB_URL') };
}

/**
 * Takes in where the local stack listens, for the test workers to inherit. `npm run stack:up` writes
 * the file. What the shell has already set is not replaced, hence the check.
 */
export function loadStackEnv(): StackEnv {
  const envFile = fileURLToPath(new URL('../.env.stack', import.meta.url));
  if (!existsSync(envFile)) throw new Error('No .env.stack: run `npm run stack:up` first.');
  process.loadEnvFile(envFile);
  return checkStackEnv(process.env);
}
