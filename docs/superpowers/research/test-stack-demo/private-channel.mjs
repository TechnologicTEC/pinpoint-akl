import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
const admin = new pg.Pool({ connectionString: process.env.DB_URL });
const mk = () => createClient(process.env.API_URL, process.env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const sub = (client, topic, priv, got) => new Promise((res) => {
  const ch = client.channel(topic, { config: { private: priv } });
  ch.on('broadcast', { event: '*' }, (m) => got.push(m)).subscribe((s, e) => { if (s !== 'CLOSED') res(`${s}${e ? ' ' + e.message : ''}`); });
  setTimeout(() => res('no answer in 8s'), 8000);
});
try {
  await admin.query(`drop policy if exists demo_private_read on realtime.messages`);
  await admin.query(`create policy demo_private_read on realtime.messages for select to authenticated using (realtime.topic() like 'demo-private:%')`);
  const member = mk(), outsider = mk();
  await member.auth.signInAnonymously();
  const gotM = [], gotO = [];
  console.log('member (signed in) subscribe private  :', await sub(member, 'demo-private:1', true, gotM));
  console.log('outsider (anon key only) subscribe    :', await sub(outsider, 'demo-private:1', true, gotO));
  await admin.query(`select realtime.send('{"hello":"private"}'::jsonb, 'ping', 'demo-private:1', true)`);
  await new Promise((r) => setTimeout(r, 1500));
  console.log('member received  :', JSON.stringify(gotM));
  console.log('outsider received:', JSON.stringify(gotO));
} finally {
  await admin.query(`drop policy if exists demo_private_read on realtime.messages`);
  await admin.end(); process.exit(0);
}
