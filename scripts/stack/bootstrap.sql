-- Test-only additions on top of the local Supabase stack. Idempotent. Never apply this to the
-- hosted project. `npm run stack:up` applies it after the migrations, and `npm run test:server`
-- applies it again after its database reset.

create schema if not exists test_support;
revoke all on schema test_support from public, anon, authenticated;

-- A fake player, shaped like the row Auth writes for an anonymous sign-in.
create or replace function test_support.create_user(p_id uuid)
returns uuid
language sql
set search_path = ''
as $$
  insert into auth.users (instance_id, id, aud, role, is_anonymous,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{}'::jsonb, '{}'::jsonb, now(), now());
  select p_id;
$$;

-- What realtime.send() recorded, for assertions.
create or replace view test_support.broadcasts as
  select topic, event, payload, private, inserted_at
  from realtime.messages
  where extension = 'broadcast';
