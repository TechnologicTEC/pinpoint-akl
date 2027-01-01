import { expect, test } from 'vitest';
import { checkStackEnv } from './stackEnv';

const LOCAL = {
  API_URL: 'http://127.0.0.1:54321',
  ANON_KEY: 'key',
  DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
};

test('a stack on this computer will do', () => {
  expect(checkStackEnv(LOCAL)).toEqual(LOCAL);
  expect(() => checkStackEnv({ ...LOCAL, API_URL: 'http://localhost:54321' })).not.toThrow();
});

test.each([
  ['API_URL', 'https://abcdefgh.supabase.co'],
  ['DB_URL', 'postgresql://postgres:secret@db.abcdefgh.supabase.co:5432/postgres'],
  ['DB_URL', 'postgresql://postgres:secret@127.0.0.1.example.com:5432/postgres'],
  ['DB_URL', 'postgresql://postgres:secret@127.0.0.1:5432/postgres?host=db.example.com'],
])('refuses %s=%s without repeating what is in it', (name, value) => {
  const check = () => checkStackEnv({ ...LOCAL, [name]: value });
  expect(check).toThrow(new RegExp(`^${name} is not a stack on this computer`));
  expect(check).not.toThrow(/secret/);
});

test.each(['API_URL', 'ANON_KEY', 'DB_URL'])('refuses to start without %s', (name) => {
  expect(() => checkStackEnv({ ...LOCAL, [name]: undefined })).toThrow(`.env.stack has no ${name}.`);
});
