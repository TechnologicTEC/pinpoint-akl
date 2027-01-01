import { admin, rpc } from './helpers';

export type Settings = { movement: string; time_limit_s: number | null; rounds: number };
export type Lobby = {
  id: string;
  code: string;
  host_id: string;
  mode: string;
  map: { slug: string; online: boolean };
  settings: Settings;
  status: string;
  version: number;
};
export type Member = {
  player_id: string;
  nickname: string;
  level: number;
  team: number | null;
  ready: boolean;
  is_host: boolean;
  is_me: boolean;
  joined_at: string;
};
export type State = { lobby: Lobby; members: Member[]; match: null; server_now: string };

export const S90: Settings = { movement: 'move', time_limit_s: 90, rounds: 5 };

/** A new lobby hosted by `host`: Live Classic on `central` with `S90`, unless `opts` says otherwise. */
export function makeLobby(
  host: string,
  {
    mode = 'classic',
    map = 'central',
    settings = S90,
  }: { mode?: string; map?: string; settings?: Settings } = {},
): Promise<State> {
  return rpc<State>(host, 'create_lobby', {
    p_mode: mode,
    p_map_slug: map,
    p_settings: settings,
  });
}

/** Join `players` to the lobby with this code, one after the other. */
export async function joinAll(code: string, players: string[]): Promise<void> {
  for (const player of players) await rpc<State>(player, 'join_lobby', { p_code: code });
}

/** What was broadcast on a lobby's topic, oldest first. */
export async function broadcasts(
  lobbyId: string,
): Promise<{ event: string; payload: Record<string, unknown> }[]> {
  const { rows } = await admin.query<{ event: string; payload: Record<string, unknown> }>(
    `select event, payload from realtime.messages
     where topic = 'lobby:' || $1 and extension = 'broadcast'
     order by inserted_at`,
    [lobbyId],
  );
  return rows;
}

/** Forget what was broadcast on a lobby's topic so far. */
export async function clearBroadcasts(lobbyId: string): Promise<void> {
  await admin.query(`delete from realtime.messages where topic = 'lobby:' || $1`, [lobbyId]);
}
