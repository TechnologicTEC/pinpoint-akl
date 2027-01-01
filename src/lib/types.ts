export type LatLng = { lat: number; lng: number };
export type Bounds = { south: number; west: number; north: number; east: number };
export type Movement = 'move' | 'nomove' | 'nmpz';
export type PanoTarget = { panoId: string } | LatLng;

export interface PanoViewProps {
  target: PanoTarget;
  heading?: number;
  movement: Movement;
  onReady?: (resolved: LatLng | null) => void; // null when the provider hides the position
  onError?: (error: Error) => void;
  resetSignal?: number; // a change returns the view to its start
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
}

export type GameSettings = { movement: Movement; timeLimitS: number | null; rounds: number };

export type MapInfo = {
  slug: string;
  name: string;
  description: string;
  bounds: Bounds;
  scaleM: number;
  locationCount: number;
};

export type GameHandle = { gameId: string; map: MapInfo; settings: GameSettings };

export type RoundInfo = {
  roundNo: number;
  totalRounds: number;
  target: PanoTarget;
  heading: number;
  startedAt: string;
  deadline: string | null;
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
};

export interface GameApi {
  listMaps(): Promise<MapInfo[]>;
  startGame(mapSlug: string, settings: GameSettings, challengeSlug?: string): Promise<GameHandle>;
  getGame(gameId: string): Promise<GameHandle & { status: 'active' | 'finished' }>;
  getRound(gameId: string): Promise<RoundInfo>; // current unanswered round
  submitGuess(
    gameId: string,
    roundNo: number,
    guess: LatLng | null,
    resolvedActual?: LatLng,
  ): Promise<GuessResult>; // resolvedActual is honoured only by the local backend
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
  | 'no_locations';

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
