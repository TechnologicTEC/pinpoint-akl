// Block until Auth, REST and Realtime all answer through the API gateway.
// `supabase start` and `supabase db reset` return a few seconds before the Realtime websocket
// accepts connections, so a test that starts at once would fail to subscribe. After a reset Realtime
// can also answer for about half a second while it sets up its own tables, and then restart, so it is
// ready only once a connection has lasted.
//
//   node --env-file=.env.stack scripts/stack/wait-ready.mjs

const { API_URL, ANON_KEY } = process.env;
if (!API_URL || !ANON_KEY) {
  console.error('API_URL and ANON_KEY are not set: run with --env-file=.env.stack');
  process.exit(1);
}
const deadline = Date.now() + Number(process.env.READY_TIMEOUT_MS ?? 60_000);
const LASTING_MS = 2_000; // longer than Realtime answers for before it restarts
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function httpOk(path) {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: { apikey: ANON_KEY },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Join a throwaway public channel over the websocket, as a browser would, and stay in it. */
function realtimeOk() {
  const url = `${API_URL.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${ANON_KEY}&vsn=1.0.0`;
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    const finish = (ok) => {
      clearTimeout(timer);
      resolve(ok);
      socket.close();
    };
    let timer = setTimeout(() => finish(false), 3000);
    socket.onerror = () => finish(false);
    socket.onclose = () => finish(false);
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          topic: `realtime:ready-probe-${Date.now()}`,
          event: 'phx_join',
          payload: { config: { private: false } },
          ref: '1',
          join_ref: '1',
        }),
      );
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.event === 'phx_reply' && message.ref === '1') {
        if (message.payload.status !== 'ok') return finish(false);
        clearTimeout(timer);
        timer = setTimeout(() => finish(true), LASTING_MS);
      } else if (message.event === 'phx_error' || message.event === 'phx_close') {
        finish(false);
      }
    };
  });
}

const checks = {
  auth: () => httpOk('/auth/v1/health'),
  rest: () => httpOk('/rest/v1/rpc/ping'), // answers once the migrated schema is loaded
  realtime: realtimeOk,
};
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
