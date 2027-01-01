-- bootstrap.sql : test-only additions on top of the REAL Supabase local stack.
-- Applied by setup.sh after `supabase start`. Idempotent. Never ship this to production.
--
-- The stack already provides: roles anon / authenticated / service_role / authenticator,
-- auth.users, auth.uid(), auth.jwt(), auth.role(), and the real realtime.send() that
-- inserts into realtime.messages. Nothing is stubbed here.

-- PostGIS ships in the image but is not installed. The hosted dashboard installs
-- extensions into the "extensions" schema, so do the same. (In the real project this
-- line belongs in the first migration, because production needs it too.)
create extension if not exists postgis with schema extensions;

create schema if not exists test_support;
revoke all on schema test_support from public, anon, authenticated;

-- A fake player, shaped like the row GoTrue writes for signInAnonymously().
create or replace function test_support.create_user(p_id uuid)
returns uuid
language sql
set search_path = ''
as $$
  insert into auth.users (instance_id, id, aud, role, is_anonymous,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{}'::jsonb, '{}'::jsonb, now(), now())
  on conflict (id) do nothing;
  select p_id;
$$;

-- What realtime.send() recorded, for assertions.
create or replace view test_support.broadcasts as
  select topic, event, payload, private, inserted_at
  from realtime.messages
  where extension = 'broadcast';
