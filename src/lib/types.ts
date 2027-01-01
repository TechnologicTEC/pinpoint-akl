import type { Badge } from './onlineTypes';

export type LatLng = { lat: number; lng: number };
export type Bounds = { south: number; west: number; north: number; east: number };
export type Movement = 'move' | 'nomove' | 'nmpz';
export type PanoTarget = { panoId: string } | LatLng;

export interface PanoViewProps {
  target: PanoTarget;
  heading?: number;
  movement: Movement;
  onReady?: () => void; // the panorama is showing
  onError?: (error: Error) => void; // a PanoError
  resetSignal?: number; // a change returns the view to its start
  northSignal?: number; // a change turns the view to face north
  onHeadingChange?: (heading: number) => void; // for the compass
}

export interface GuessMapProps {
  bounds: Bounds;
  guess: LatLng | null;
  onGuessChange: (guess: LatLng) => void;
  disabled?: boolean;
}

export interface ResultMapProps {
  bounds: Bounds;
  rounds: { actual: LatLng; guess: LatLng | null; label?: string; color?: string }[];
  // Outlines, drawn filled. A ring inside another is a hole.
  areas?: { paths: LatLng[][]; color?: string }[];
}

export type GameSettings = { movement: Movement; timeLimitS: number | null; rounds: number };

export type GameMode = 'classic' | 'daily' | 'challenge' | 'streak';

export type MapInfo = {
  slug: string;
  name: string;
  description: string;
  bounds: Bounds;
  scaleM: number;
  locationCount: number;
  online?: boolean; // true when games on it are saved on the server
};

export type GameHandle = {
  gameId: string;
  map: MapInfo;
  settings: GameSettings;
  // Only the server says these.
  mode?: GameMode;
  challengeSlug?: string | null;
};

export type RoundInfo = {
  roundNo: number;
  totalRounds: number;
  target: PanoTarget;
  heading: number;
  startedAt: string;
  deadline: string | null; // on this device's clock
  totalScore: number;
};

export type GuessResult = {
  roundNo: number;
  actual: LatLng;
  guess: LatLng | null;
  distanceM: number | null;
  score: number;
  totalScore: number;
  finished: boolean;
};

export type GameSummary = {
  gameId: string;
  map: MapInfo;
  settings: GameSettings;
  totalScore: number;
  rounds: GuessResult[];
  finishedAt: string;
  // Only the server says these.
  mode?: GameMode;
  challengeSlug?: string | null;
  xpGained?: number;
  newBadges?: Badge[];
  streak?: number | null; // null unless it was a streak game
};

export interface GameApi {
  listMaps(): Promise<MapInfo[]>;
  startGame(mapSlug: string, settings: GameSettings, challengeSlug?: string): Promise<GameHandle>;
  getGame(gameId: string): Promise<GameHandle & { status: 'active' | 'finished' }>;
  getRound(gameId: string): Promise<RoundInfo>; // current unanswered round
  submitGuess(gameId: string, roundNo: number, guess: LatLng | null): Promise<GuessResult>;
  reportBadLocation(gameId: string, roundNo: number): Promise<RoundInfo>; // swaps in another location
  getSummary(gameId: string): Promise<GameSummary>;
}

export type GameErrorCode =
  | 'unknown_map'
  | 'unknown_game'
  | 'invalid_settings'
  | 'wrong_round'
  | 'game_finished'
  | 'game_not_finished'
  | 'no_locations'
  | 'not_signed_in'
  | 'invalid_guess'
  | 'unknown_challenge'
  | 'already_played'
  | 'not_allowed'
  | 'invalid_nickname'
  | 'nickname_taken'
  | 'rate_limited'
  | 'unknown_lobby'
  | 'lobby_full'
  | 'not_host'
  | 'not_in_lobby'
  | 'match_running'
  | 'not_enough_players'
  | 'too_many_players'
  | 'bad_teams'
  | 'unknown_match'
  | 'not_in_match'
  | 'already_guessed'
  | 'round_over'
  | 'server_unavailable'; // the client's own: the server could not be reached or made no sense

export class GameError extends Error {
  constructor(
    public code: GameErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'GameError';
  }
}

export const DEFAULT_SETTINGS: GameSettings = { movement: 'move', timeLimitS: null, rounds: 5 };

// 'not_found': no panorama for this target. 'provider_down': key, quota or network failure.
export class PanoError extends Error {
  constructor(
    public kind: 'not_found' | 'provider_down',
    message?: string,
  ) {
    super(message ?? kind);
    this.name = 'PanoError';
  }
}
