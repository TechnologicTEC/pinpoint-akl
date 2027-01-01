// demo.mjs - proves the local Supabase stack behaves like a hosted project for the things the
// game relies on. Run:  node --env-file=.env.stack demo.mjs   (after bash setup.sh)
// Exits non-zero on the first failed assertion. Safe to run repeatedly.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const { DB_URL, API_URL, ANON_KEY } = process.env;
assert.ok(DB_URL && API_URL && ANON_KEY, 'run with --env-file=.env.stack (written by setup.sh)');

// Two pools: "admin" is the postgres role (what migrations run as); "api" logs in as
// authenticator, the role PostgREST logs in as before it switches role for each request.
const admin = new pg.Pool({ connectionString: DB_URL, max: 2 });
const api = new pg.Pool({ connectionString: DB_URL.replace('postgres:postgres@', 'authenticator:postgres@'), max: 4 });

const step = (label) => console.log(`\n== ${label}`);
const ok = (msg) => console.log(`   ok  ${msg}`);

/** Run fn inside one transaction as `role` with the given JWT claims, exactly as PostgREST does. */
async function asRole(role, claims, fn) {
  const c = await api.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [
      role,
      JSON.stringify({ role, ...claims }),
    ]);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}
const asUser = (uid, fn) => asRole('authenticated', { sub: uid, aud: 'authenticated', is_anonymous: true }, fn);
const asAnon = (fn) => asRole('anon', {}, fn);
const pgError = async (p) => p.then(() => null, (e) => e);

const alice = randomUUID();
const bob = randomUUID();
const topic = `demo-game:${randomUUID().slice(0, 8)}`;

try {
  step('stack');
  const v = (await admin.query(`select version() as pg, extensions.postgis_lib_version() as postgis`)).rows[0];
  ok(`${v.pg.split(' on ')[0]}, PostGIS ${v.postgis}`);

  // ---------------------------------------------------------------- (a) two fake users
  step('(a) two fake users in auth.users');
  for (const id of [alice, bob]) await admin.query('select test_support.create_user($1)', [id]);
  const users = await admin.query('select id, role, is_anonymous from auth.users where id = any($1)', [[alice, bob]]);
  assert.equal(users.rowCount, 2);
  ok(`alice=${alice}  bob=${bob}`);

  // ------------------------------------------- (b) table with RLS + SECURITY DEFINER function
  step('(b) table with RLS and a SECURITY DEFINER function with an empty search_path');
  await admin.query(`
    drop function if exists public.demo_submit_guess(int, double precision, double precision, text);
    drop table if exists public.demo_guesses, public.demo_suburbs;

    create table public.demo_suburbs (
      name text primary key,
      geom extensions.geometry(Polygon, 4326) not null
    );
    create index demo_suburbs_geom on public.demo_suburbs using gist (geom);
    alter table public.demo_suburbs enable row level security;   -- no policies: unreachable from the API

    insert into public.demo_suburbs (name, geom) values
      ('Auckland Central', extensions.st_geomfromtext('POLYGON((174.755 -36.855, 174.775 -36.855, 174.775 -36.840, 174.755 -36.840, 174.755 -36.855))', 4326)),
      ('Devonport',        extensions.st_geomfromtext('POLYGON((174.785 -36.835, 174.810 -36.835, 174.810 -36.815, 174.785 -36.815, 174.785 -36.835))', 4326));

    create table public.demo_guesses (
      id         bigint generated always as identity primary key,
      user_id    uuid not null references auth.users (id) on delete cascade,
      round      int  not null,
      suburb     text,
      created_at timestamptz not null default now()
    );
    alter table public.demo_guesses enable row level security;
    create policy demo_guesses_select_own on public.demo_guesses
      for select to authenticated using (user_id = (select auth.uid()));
    -- deliberately no insert/update/delete policy: writes only through the function below

    create function public.demo_submit_guess(p_round int, p_lng double precision, p_lat double precision, p_topic text)
    returns public.demo_guesses
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
      v_uid    uuid := auth.uid();
      v_suburb text;
      v_row    public.demo_guesses;
    begin
      if v_uid is null then
        raise exception 'not signed in' using errcode = '28000';
      end if;
      select s.name into v_suburb
        from public.demo_suburbs s
       where extensions.st_contains(s.geom, extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326));
      insert into public.demo_guesses (user_id, round, suburb)
        values (v_uid, p_round, v_suburb)
        returning * into v_row;
      perform realtime.send(
        jsonb_build_object('round', p_round, 'suburb', v_suburb, 'guess_id', v_row.id),
        'guess_submitted', p_topic, false);
      return v_row;
    end
    $fn$;
    -- Supabase's default privileges grant EXECUTE to anon as well, so revoke it by name.
    revoke execute on function public.demo_submit_guess(int, double precision, double precision, text) from public, anon;
    grant  execute on function public.demo_submit_guess(int, double precision, double precision, text) to authenticated;
    notify pgrst, 'reload schema';
  `);
  ok('created public.demo_suburbs, public.demo_guesses, public.demo_submit_guess()');

  // ------------------------------------- (c) call as each user; isolation; direct write refused
  step('(c) each user calls the function in their own transaction (role + JWT claims set per transaction)');
  const sql = 'select * from public.demo_submit_guess($1, $2, $3, $4)';
  const a1 = await asUser(alice, (c) => c.query(sql, [1, 174.7623, -36.8485, topic])); // Sky Tower
  const a2 = await asUser(alice, (c) => c.query(sql, [2, 174.7965, -36.828, topic])); //  Devonport
  const b1 = await asUser(bob, (c) => c.query(sql, [1, 174.764, -36.877, topic])); //     Mt Eden: no polygon
  assert.equal(a1.rows[0].user_id, alice);
  assert.equal(a1.rows[0].suburb, 'Auckland Central');
  assert.equal(a2.rows[0].suburb, 'Devonport');
  assert.equal(b1.rows[0].user_id, bob);
  assert.equal(b1.rows[0].suburb, null);
  ok('alice: round 1 -> Auckland Central, round 2 -> Devonport; bob: round 1 -> (no suburb)');

  const who = await asUser(alice, (c) => c.query('select current_user, session_user, auth.uid() as uid, auth.role() as role, auth.jwt() as jwt'));
  assert.deepEqual([who.rows[0].current_user, who.rows[0].session_user, who.rows[0].uid, who.rows[0].role], ['authenticated', 'authenticator', alice, 'authenticated']);
  ok(`inside the transaction: current_user=authenticated session_user=authenticator auth.uid()=alice auth.jwt().is_anonymous=${who.rows[0].jwt.is_anonymous}`);

  const seenByAlice = await asUser(alice, (c) => c.query('select user_id, round, suburb from public.demo_guesses order by round'));
  const seenByBob = await asUser(bob, (c) => c.query('select user_id, round, suburb from public.demo_guesses order by round'));
  const seenByAnon = await asAnon((c) => c.query('select * from public.demo_guesses'));
  const total = (await admin.query('select count(*)::int as n from public.demo_guesses')).rows[0].n;
  assert.equal(total, 3);
  assert.equal(seenByAlice.rowCount, 2);
  assert.ok(seenByAlice.rows.every((r) => r.user_id === alice));
  assert.equal(seenByBob.rowCount, 1);
  assert.ok(seenByBob.rows.every((r) => r.user_id === bob));
  assert.equal(seenByAnon.rowCount, 0);
  ok(`table holds ${total} rows; alice sees ${seenByAlice.rowCount}, bob sees ${seenByBob.rowCount}, anon sees ${seenByAnon.rowCount}`);

  const insertErr = await pgError(asUser(alice, (c) => c.query('insert into public.demo_guesses (user_id, round) values ($1, 9)', [alice])));
  assert.equal(insertErr?.code, '42501');
  ok(`direct INSERT as authenticated refused: ${insertErr.code} "${insertErr.message}"`);

  const forgeErr = await pgError(asUser(alice, (c) => c.query('insert into public.demo_guesses (user_id, round) values ($1, 9)', [bob])));
  assert.equal(forgeErr?.code, '42501');
  // Supabase preloads the "safeupdate" library for API roles: UPDATE/DELETE with no WHERE is an error.
  const noWhere = await pgError(asUser(alice, (c) => c.query(`update public.demo_guesses set suburb = 'hacked'`)));
  assert.equal(noWhere?.code, '21000');
  ok(`UPDATE without WHERE as an API role: ${noWhere.code} "${noWhere.message}" (safeupdate, as on hosted)`);
  const upd = await asUser(alice, (c) => c.query(`update public.demo_guesses set suburb = 'hacked' where round > 0`));
  const del = await asUser(alice, (c) => c.query('delete from public.demo_guesses where round > 0'));
  assert.equal(upd.rowCount, 0);
  assert.equal(del.rowCount, 0);
  ok('direct UPDATE and DELETE as authenticated touch 0 rows (no policy)');

  const suburbsErr = await asUser(alice, (c) => c.query('select * from public.demo_suburbs'));
  assert.equal(suburbsErr.rowCount, 0);
  ok('polygon table with RLS and no policy returns 0 rows to authenticated, yet the definer function reads it');

  const anonErr = await pgError(asAnon((c) => c.query(sql, [1, 174.7623, -36.8485, topic])));
  assert.equal(anonErr?.code, '42501');
  ok(`anon cannot execute the function: ${anonErr.code} "${anonErr.message}"`);

  // -------------------------------------------------------------- (d) ST_Contains directly
  step('(d) ST_Contains point-in-polygon');
  const pip = await admin.query(
    `select p.label, s.name as suburb
       from (values ('Sky Tower', 174.7623, -36.8485), ('Devonport wharf', 174.7965, -36.8280), ('Mt Eden summit', 174.7640, -36.8770)) as p(label, lng, lat)
       left join public.demo_suburbs s
         on extensions.st_contains(s.geom, extensions.st_setsrid(extensions.st_makepoint(p.lng, p.lat), 4326))
      order by p.label`,
  );
  assert.deepEqual(pip.rows, [
    { label: 'Devonport wharf', suburb: 'Devonport' },
    { label: 'Mt Eden summit', suburb: null },
    { label: 'Sky Tower', suburb: 'Auckland Central' },
  ]);
  for (const r of pip.rows) ok(`${r.label} -> ${r.suburb ?? '(outside every polygon)'}`);
  const plan = await admin.query(
    `explain (costs off) select name from public.demo_suburbs s
      where extensions.st_contains(s.geom, extensions.st_setsrid(extensions.st_makepoint(174.7623, -36.8485), 4326))`,
  );
  ok(`plan: ${plan.rows.map((r) => r['QUERY PLAN'].trim()).join(' | ')}`);

  // ------------------------------------------------- (e) realtime.send: what was recorded
  step('(e) realtime.send() called by the function: rows recorded in realtime.messages');
  const sent = await admin.query('select event, payload, private from test_support.broadcasts where topic = $1 order by inserted_at', [topic]);
  assert.equal(sent.rowCount, 3);
  assert.ok(sent.rows.every((r) => r.event === 'guess_submitted' && r.private === false));
  assert.deepEqual(sent.rows.map((r) => r.payload.suburb), ['Auckland Central', 'Devonport', null]);
  for (const r of sent.rows) ok(`topic=${topic} event=${r.event} private=${r.private} payload=${JSON.stringify(r.payload)}`);

  // ---- (f) beyond the brief: the same thing through the real API, as the browser will do it
  step('(f) real path: anonymous sign-in (GoTrue) -> rpc (PostgREST) -> broadcast received (Realtime websocket)');
  const mk = () => createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const carol = mk();
  const dave = mk();
  const { data: cs, error: ce } = await carol.auth.signInAnonymously();
  const { data: ds, error: de } = await dave.auth.signInAnonymously();
  assert.ifError(ce);
  assert.ifError(de);
  ok(`carol=${cs.user.id} dave=${ds.user.id} (is_anonymous=${cs.user.is_anonymous})`);

  const topic2 = `demo-game:${randomUUID().slice(0, 8)}`;
  const received = [];
  const channel = dave.channel(topic2);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('realtime subscribe timed out')), 15000);
    channel
      .on('broadcast', { event: 'guess_submitted' }, (msg) => received.push(msg))
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') { clearTimeout(t); resolve(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(t); reject(err ?? new Error(status)); }
      });
  });
  ok(`dave subscribed to ${topic2}`);

  const rpc = await carol.rpc('demo_submit_guess', { p_round: 1, p_lng: 174.7623, p_lat: -36.8485, p_topic: topic2 });
  assert.ifError(rpc.error);
  assert.equal(rpc.data.user_id, cs.user.id);
  assert.equal(rpc.data.suburb, 'Auckland Central');
  ok(`carol rpc -> ${JSON.stringify(rpc.data)}`);

  const t0 = Date.now();
  while (received.length === 0 && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 50));
  assert.equal(received.length, 1, 'dave should receive exactly one broadcast');
  assert.equal(received[0].event, 'guess_submitted');
  assert.equal(received[0].payload.suburb, 'Auckland Central');
  ok(`dave received after ${Date.now() - t0} ms: ${JSON.stringify(received[0])}`);

  const carolRows = await carol.from('demo_guesses').select('user_id, round, suburb');
  const daveRows = await dave.from('demo_guesses').select('user_id, round, suburb');
  assert.equal(carolRows.data.length, 1);
  assert.equal(daveRows.data.length, 0);
  const restInsert = await carol.from('demo_guesses').insert({ user_id: cs.user.id, round: 9 });
  assert.equal(restInsert.error?.code, '42501');
  const anonRpc = await mk().rpc('demo_submit_guess', { p_round: 1, p_lng: 174.7623, p_lat: -36.8485, p_topic: topic2 });
  assert.equal(anonRpc.error?.code, '42501');
  ok(`via REST: carol sees ${carolRows.data.length} row, dave sees ${daveRows.data.length}; insert -> ${restInsert.error.code}; signed-out rpc -> ${anonRpc.error.code}`);

  // Close the websocket explicitly, otherwise the Node process lingers for about a minute.
  await dave.removeChannel(channel);
  for (const client of [carol, dave]) {
    await client.auth.signOut();
    await client.realtime.disconnect();
  }

  // ------------------------------------------------------------------------- cleanup
  await admin.query(`
    drop function if exists public.demo_submit_guess(int, double precision, double precision, text);
    drop table if exists public.demo_guesses, public.demo_suburbs;
  `);
  await admin.query('delete from auth.users where id = any($1)', [[alice, bob, cs.user.id, ds.user.id]]);
  console.log('\nALL CHECKS PASSED');
} catch (e) {
  console.error('\nFAILED:', e);
  process.exitCode = 1;
} finally {
  await admin.end();
  await api.end();
  // supabase-js leaves a 10 s timer behind after removeChannel(); do not wait for it.
  process.exit(process.exitCode ?? 0);
}
