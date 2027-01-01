// wait-ready.mjs - block until Auth, REST and Realtime all answer through the API gateway.
// `supabase start` and `supabase db reset` return a few seconds before the Realtime websocket
// accepts connections, so tests that start at once see "channel error: transport failure".
import { createClient } from '@supabase/supabase-js';

const { API_URL, ANON_KEY } = process.env;
const deadline = Date.now() + Number(process.env.READY_TIMEOUT_MS ?? 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function httpOk(path) {
  try {
    const res = await fetch(`${API_URL}${path}`, { headers: { apikey: ANON_KEY } });
    return res.ok;
  } catch {
    return false;
  }
}

async function realtimeOk() {
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 3000);
      client.channel(`ready-probe-${Date.now()}`).subscribe((status) => {
        if (status === 'SUBSCRIBED') { clearTimeout(timer); resolve(true); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); resolve(false); }
      });
    });
  } finally {
    await client.removeAllChannels();
    await client.realtime.disconnect();
  }
}

const checks = { auth: () => httpOk('/auth/v1/health'), rest: () => httpOk('/rest/v1/'), realtime: realtimeOk };
const t0 = Date.now();
let pending = Object.keys(checks);
while (pending.length && Date.now() < deadline) {
  const results = await Promise.all(pending.map(async (name) => [name, await checks[name]()]));
  pending = results.filter(([, ok]) => !ok).map(([name]) => name);
  if (pending.length) await sleep(500);
}
if (pending.length) {
  console.error(`not ready after ${Date.now() - t0} ms: ${pending.join(', ')}`);
  process.exit(1);
}
console.log(`auth, rest and realtime ready after ${Date.now() - t0} ms`);
process.exit(0);
