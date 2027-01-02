// The shapes of live multiplayer, as the client sees them.
import type { GameSettings, LatLng, MapInfo } from './types';

export type PartyMode = 'classic' | 'duel' | 'team_duel' | 'last_standing' | 'survival';
export type ReactionKind = 'wave' | 'gg' | 'wow' | 'ha' | 'hmm' | 'ouch';

export type LobbyInfo = {
  id: string;
  code: string;
  hostId: string;
  mode: PartyMode;
  map: MapInfo;
  settings: GameSettings;
  status: 'open' | 'in_match' | 'closed';
  version: number; // goes up with every change to the lobby or its match
  hostAway: boolean; // not heard from for 90 s: another member may take over
};

export type Member = {
  playerId: string;
  nickname: string;
  level: number;
  team: 1 | 2 | null;
  ready: boolean;
  isHost: boolean;
  isMe: boolean;
  joinedAt: string;
};

export type MatchPlayer = {
  playerId: string;
  nickname: string;
  team: 1 | 2 | null;
  inMatch: boolean;
  left: boolean;
  hasGuessed: boolean;
  totalScore: number;
  health: number | null; // duel only
  lives: number | null; // survival only
  eliminatedRound: number | null;
  place: number | null; // once the match is over
};

export type RoundGuess = {
  playerId: string;
  guess: LatLng | null;
  distanceM: number | null;
  score: number;
  correct: boolean | null; // survival only
  lifeLost: boolean | null; // survival only
  livesLost: number | null; // survival only: how many really went
  eliminated: boolean;
  damage: number | null; // the duel modes only
};

export type RoundResult = {
  roundNo: number;
  actual: LatLng;
  actualSuburb: { id: string; name: string; paths: LatLng[][] } | null;
  guesses: RoundGuess[];
  damage: { toPlayer: string | null; toTeam: 1 | 2 | null; amount: number } | null;
};

// The times in a snapshot are on the server's clock: see src/party/clock.ts.
export type MatchState = {
  matchId: string;
  mode: PartyMode;
  map: MapInfo;
  settings: GameSettings;
  status: 'active' | 'finished' | 'abandoned'; // settled while the last round's results show
  phase: 'guessing' | 'results' | 'over';
  roundNo: number;
  totalRounds: number | null; // classic only
  multiplier: number;
  // These four are set while guessing.
  target: { panoId: string } | null;
  heading: number | null;
  startedAt: string | null;
  deadline: string | null;
  phaseEndsAt: string | null;
  players: MatchPlayer[];
  teams: { team: 1 | 2; health: number }[] | null; // team_duel only
  myGuess: LatLng | null;
  iAmIn: boolean;
  result: RoundResult | null; // the last round's, once it has one
  winners: string[] | null;
  winningTeam: 1 | 2 | null;
  xpGained: number | null; // the caller's, once the match is over
};

export type PartyState = {
  lobby: LobbyInfo;
  members: Member[];
  match: MatchState | null;
  serverNow: string;
};

/** How many can play each mode, and the round time it starts with. */
export const MODE_LIMITS: Record<PartyMode, { min: number; max: number; defaultLimitS: number }> = {
  classic: { min: 2, max: 10, defaultLimitS: 90 },
  duel: { min: 2, max: 2, defaultLimitS: 60 },
  team_duel: { min: 2, max: 6, defaultLimitS: 60 },
  last_standing: { min: 3, max: 10, defaultLimitS: 60 },
  survival: { min: 3, max: 10, defaultLimitS: 60 },
};

export interface PartyApi {
  createLobby(mode: PartyMode, mapSlug: string, settings: GameSettings): Promise<PartyState>;
  joinLobby(code: string): Promise<PartyState>;
  leaveLobby(lobbyId: string): Promise<void>;
  updateLobby(
    lobbyId: string,
    mode: PartyMode,
    mapSlug: string,
    settings: GameSettings,
  ): Promise<PartyState>;
  setReady(lobbyId: string, ready: boolean): Promise<PartyState>;
  setTeam(lobbyId: string, team: 1 | 2): Promise<PartyState>;
  startMatch(lobbyId: string): Promise<PartyState>;
  getState(lobbyId: string): Promise<PartyState>;
  guess(matchId: string, roundNo: number, pin: LatLng): Promise<PartyState>;
  tick(matchId: string): Promise<PartyState>;
  reportBad(matchId: string, roundNo: number): Promise<PartyState>;
  rematch(lobbyId: string): Promise<PartyState>;
  /** Makes the player the host in place of one who is away. */
  claimHost(lobbyId: string): Promise<PartyState>;
  react(lobbyId: string, kind: ReactionKind): Promise<void>;
  /** Listens on the lobby's private topic. Returns a function that stops listening. */
  subscribe(
    lobbyId: string,
    handlers: {
      onChanged(version: number): void;
      onReaction(playerId: string, kind: ReactionKind): void;
      onPresence(onlineIds: string[]): void;
      onStatus?(connected: boolean): void;
    },
  ): () => void;
}
