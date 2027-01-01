// The shapes of the features that need the server, as the client sees them.
import type { GameHandle, GameMode, GameSettings, LatLng, MapInfo, Movement } from './types';

export type Badge = { slug: string; name: string; description: string };

export type Profile = {
  id: string;
  nickname: string;
  avatar: number;
  xp: number;
  level: number;
  bestStreak: number;
  dailyStreak: number;
  gamesPlayed: number;
  bestScore: number;
  badges: (Badge & { awardedAt: string | null })[];
  isMe: boolean;
  isAdmin: boolean;
  createdAt: string;
};

export type GameListItem = {
  gameId: string;
  mapSlug: string;
  mapName: string;
  mode: GameMode;
  status: 'active' | 'finished';
  totalScore: number;
  roundNo: number;
  totalRounds: number;
  createdAt: string;
  finishedAt: string | null;
};

export type Period = 'all' | 'week' | 'day';

export type LeaderboardEntry = {
  rank: number;
  playerId: string;
  nickname: string;
  level: number;
  totalScore: number;
  finishedAt: string;
  isMe: boolean;
};

export type Leaderboard = {
  entries: LeaderboardEntry[];
  me: { rank: number; totalScore: number } | null;
};

export type ChallengeInfo = {
  slug: string;
  map: MapInfo;
  settings: GameSettings;
  dailyDate: string | null;
  creatorNickname: string | null;
  isCreator: boolean;
  players: number;
  myGame: { gameId: string; status: 'active' | 'finished'; totalScore: number } | null;
};

export type ChallengeResults = {
  challenge: ChallengeInfo;
  entries: {
    rank: number;
    playerId: string;
    nickname: string;
    totalScore: number;
    roundScores: number[];
    finishedAt: string;
    isMe: boolean;
  }[];
};

export type StreakResult = {
  roundNo: number;
  correct: boolean;
  actual: LatLng;
  guess: LatLng;
  actualSuburb: { id: string; name: string; paths: LatLng[][] };
  guessSuburb: { id: string; name: string } | null;
  streak: number;
  finished: boolean;
  bestStreak: number;
};

export type PoolStatus = {
  suburbs: number;
  checked: number[];
  verifiedByMap: Record<string, number>;
  stale: { id: number; lat: number; lng: number }[];
};

export type CheckedRow = { extId: number; lat: number; lng: number; panoId: string | null };

export interface OnlineApi {
  getProfile(id?: string): Promise<Profile>; // no id: the caller's own
  setNickname(nickname: string): Promise<Profile>;
  myGames(limit?: number): Promise<GameListItem[]>;
  leaderboard(mapSlug: string, movement: Movement, period: Period): Promise<Leaderboard>;
  getDaily(): Promise<ChallengeInfo>;
  createChallenge(mapSlug: string, settings: GameSettings): Promise<ChallengeInfo>;
  getChallenge(slug: string): Promise<ChallengeInfo>;
  challengeResults(slug: string): Promise<ChallengeResults>;
  startStreak(mapSlug: string): Promise<GameHandle>;
  submitStreakGuess(gameId: string, roundNo: number, guess: LatLng): Promise<StreakResult>;
  claimAdmin(code: string): Promise<void>;
  adminStatus(): Promise<PoolStatus>;
  adminLoadSuburbs(features: unknown[]): Promise<number>;
  adminSaveChecked(rows: CheckedRow[]): Promise<number>;
  adminRecheck(rows: { id: number; panoId: string | null }[]): Promise<number>;
}
