// The shapes of the features that need the server, as the client sees them.
import type { PartyMode } from './partyTypes';
import type {
  GameHandle,
  GameMode,
  GameSettings,
  LatLng,
  MapInfo,
  MapPlace,
  Medal,
  Movement,
} from './types';

export type Badge = { slug: string; name: string; description: string };

export type Division = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';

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
  // A server from before Phase 4 says none of these. What needs one is hidden without it.
  rating?: number;
  division?: Division;
  medals?: Record<Medal, number>;
  friendship?: 'none' | 'friend' | 'asked' | 'asked_me' | null; // 'asked': by the caller
  // For the caller alone, and null on anyone else's profile.
  isGuest?: boolean | null;
  friends?: number | null;
  friendRequests?: number | null;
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

export type CommunityMap = MapInfo & {
  author: { playerId: string; nickname: string } | null;
  plays: number;
  likes: number;
  liked: boolean;
  isMine: boolean;
  published: boolean;
  publishedAt: string | null;
  createdAt: string;
};

export type MapSort = 'plays' | 'likes' | 'new';

export type ExplorerProgress = {
  suburbs: { suburbId: string; bestScore: number }[];
  available: string[]; // the suburbs that have somewhere to play
};

export type RankedStatus = {
  status: 'idle' | 'waiting' | 'matched';
  rating: number;
  division: Division;
  played: number; // rated matches this season
  waitedS: number | null;
  gap: number | null; // the rating gap allowed by now. Null while waiting: anyone
  code: string | null; // the lobby of the match, once matched
  serverNow: string;
};

export type RankedEntry = {
  rank: number;
  playerId: string;
  nickname: string;
  rating: number;
  division: Division;
  played: number;
  won: number;
  isMe: boolean;
};

export type RankedBoard = {
  season: string; // the month, as in '2027-01'
  entries: RankedEntry[];
  me: RankedEntry | null;
};

export type Friends = {
  friends: {
    playerId: string;
    nickname: string;
    level: number;
    rating: number;
    division: Division;
  }[];
  incoming: { playerId: string; nickname: string; level: number; askedAt: string }[];
  outgoing: { playerId: string; nickname: string; askedAt: string }[];
};

export type Inbox = {
  requests: number; // friend requests waiting for an answer
  invites: {
    code: string;
    from: { playerId: string; nickname: string };
    mode: PartyMode;
    mapName: string;
    sentAt: string;
  }[];
};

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

  // A server from before Phase 4 has none of what follows.
  explorerProgress(): Promise<ExplorerProgress>;

  browseMaps(
    sort: MapSort,
    page: number,
  ): Promise<{ maps: CommunityMap[]; page: number; hasMore: boolean }>;
  myMaps(): Promise<CommunityMap[]>;
  getMap(slug: string): Promise<CommunityMap>;
  createMap(name: string, description: string): Promise<CommunityMap>;
  updateMap(slug: string, name: string, description: string): Promise<CommunityMap>;
  getMapDraft(slug: string): Promise<{ map: CommunityMap; places: MapPlace[] }>;
  addMapPlace(
    slug: string,
    at: LatLng,
    panoId: string,
  ): Promise<{ place: MapPlace; locationCount: number }>;
  removeMapPlace(slug: string, placeId: number): Promise<{ locationCount: number }>;
  publishMap(
    slug: string,
    published: boolean,
  ): Promise<{ map: CommunityMap; newBadges: Badge[] }>;
  deleteMap(slug: string): Promise<void>;
  likeMap(slug: string, liked: boolean): Promise<{ likes: number; liked: boolean }>;

  rankedEnqueue(): Promise<RankedStatus>;
  rankedStatus(): Promise<RankedStatus>; // also says that the player is still waiting
  rankedCancel(): Promise<RankedStatus>;
  rankedBoard(): Promise<RankedBoard>;

  friendRequest(nickname: string): Promise<Friends>;
  friendAnswer(playerId: string, accept: boolean): Promise<Friends>;
  friendRemove(playerId: string): Promise<Friends>;
  getFriends(): Promise<Friends>;
  friendInvite(playerId: string): Promise<void>; // to the party the player is in
  getInbox(): Promise<Inbox>;
  dismissInvite(code: string): Promise<Inbox>;
}
