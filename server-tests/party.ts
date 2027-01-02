import { EARTH_RADIUS_M } from '../src/lib/geo';
import type { LatLng } from '../src/lib/types';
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
  host_away: boolean;
  ranked: boolean;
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
export type MatchPlayer = {
  player_id: string;
  nickname: string;
  team: number | null;
  in_match: boolean;
  left: boolean;
  has_guessed: boolean;
  total_score: number;
  health: number | null;
  lives: number | null;
  eliminated_round: number | null;
  place: number | null;
};
export type RoundGuess = {
  player_id: string;
  guess: LatLng | null;
  distance_m: number | null;
  score: number;
  correct: boolean | null;
  life_lost: boolean | null;
  lives_lost: number | null;
  eliminated: boolean;
  damage: number | null;
};
export type RoundResult = {
  round_no: number;
  actual: LatLng;
  actual_suburb: { id: string; name: string; paths: LatLng[][] } | null;
  guesses: RoundGuess[];
  damage: { to_player: string | null; to_team: number | null; amount: number } | null;
};
/** The ratings from before a ranked match until it is over, and from after it then. */
export type RankedResult = {
  voided: boolean;
  players: { player_id: string; rating: number; division: string; change: number | null }[];
};
export type Match = {
  match_id: string;
  mode: string;
  map: { slug: string; scale_m: number };
  settings: Settings;
  status: string;
  phase: string;
  round_no: number;
  total_rounds: number | null;
  multiplier: number;
  target: { pano_id: string } | null;
  heading: number | null;
  started_at: string | null;
  deadline: string | null;
  phase_ends_at: string | null;
  players: MatchPlayer[];
  teams: { team: number; health: number }[] | null;
  my_guess: LatLng | null;
  i_am_in: boolean;
  result: RoundResult | null;
  winners: string[] | null;
  winning_team: number | null;
  xp_gained: number | null;
  ranked: RankedResult | null;
};
export type State = { lobby: Lobby; members: Member[]; match: Match | null; server_now: string };
export type RankedStatus = {
  status: 'idle' | 'waiting' | 'matched';
  rating: number;
  division: string;
  played: number;
  waited_s: number | null;
  gap: number | null;
  code: string | null;
  server_now: string;
};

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

/** Have the ranked queue pair `a`, who waits, with `b`. Returns their match as `a` sees it. */
export async function pairUp(a: string, b: string): Promise<State> {
  await rpc<RankedStatus>(a, 'ranked_enqueue');
  const { code } = await rpc<RankedStatus>(b, 'ranked_enqueue');
  return rpc<State>(a, 'join_lobby', { p_code: code });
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

/** Start a match in the lobby, and return its first round as the host sees it. */
export function startMatch(host: string, lobbyId: string): Promise<State> {
  return rpc<State>(host, 'start_match', { p_lobby_id: lobbyId });
}

/** Where the round being guessed is: the fixture's panorama IDs give it away. */
export function answerOf(state: State): LatLng {
  const [lat, lng] = state.match!.target!.pano_id.replace('mock-', '').split(',').map(Number);
  return { lat, lng };
}

/** The point `metresNorth` metres north of `p`, with no more decimals than JSON from Postgres keeps. */
export function offset(p: LatLng, metresNorth: number): LatLng {
  const lat = p.lat + (metresNorth / EARTH_RADIUS_M) * (180 / Math.PI);
  return { lat: Number(lat.toFixed(9)), lng: p.lng };
}

/** Guess the round that `state` shows. The server refuses a null pin. */
export function guess(uid: string, state: State, pin: LatLng | null): Promise<State> {
  return rpc<State>(uid, 'match_guess', {
    p_match_id: state.match!.match_id,
    p_round_no: state.match!.round_no,
    p_lat: pin?.lat ?? null,
    p_lng: pin?.lng ?? null,
  });
}

/** Move the end of the match's current phase into the past: a round's by more than the grace. */
export async function expire(matchId: string): Promise<void> {
  await admin.query(
    `update app.match_rounds r set deadline = now() - interval '3 seconds'
     from app.matches m
     where m.id = $1 and m.phase = 'guessing' and r.match_id = m.id and r.round_no = m.round_no`,
    [matchId],
  );
  await admin.query(
    `update app.matches set phase_ends_at = now() - interval '1 second'
     where id = $1 and phase = 'results'`,
    [matchId],
  );
}

/** Let a second pass in the round being guessed: before that, no guess counts in a restarted one. */
export async function afterRestart(matchId: string): Promise<void> {
  await admin.query(
    `update app.match_rounds r
     set started_at = r.started_at - interval '1 second', deadline = r.deadline - interval '1 second'
     from app.matches m
     where m.id = $1 and r.match_id = m.id and r.round_no = m.round_no`,
    [matchId],
  );
}

/** Ask the server to do what is due in the match. */
export function tick(uid: string, matchId: string): Promise<State> {
  return rpc<State>(uid, 'match_tick', { p_match_id: matchId });
}

/**
 * Play the round that `state` shows. The players in `pins` guess in turn, except those with null; if
 * somebody is still awaited then, time runs out. Returns what the first of them sees afterwards.
 */
export async function playRound(state: State, pins: Record<string, LatLng | null>): Promise<State> {
  const matchId = state.match!.match_id;
  const [viewer] = Object.keys(pins);
  for (const [uid, pin] of Object.entries(pins)) if (pin) await guess(uid, state, pin);
  const after = await rpc<State>(viewer, 'get_lobby_state', { p_lobby_id: state.lobby.id });
  if (after.match!.phase !== 'guessing') return after;
  await expire(matchId);
  return tick(viewer, matchId);
}

/** Let the results phase run out: the next round starts, or the final standings show. */
export async function nextRound(uid: string, matchId: string): Promise<State> {
  await expire(matchId);
  return tick(uid, matchId);
}

/** Play the match's last round as `playRound` does, then let its results run out. */
export async function playLastRound(
  state: State,
  pins: Record<string, LatLng | null>,
): Promise<State> {
  await playRound(state, pins);
  return nextRound(Object.keys(pins)[0], state.match!.match_id);
}
