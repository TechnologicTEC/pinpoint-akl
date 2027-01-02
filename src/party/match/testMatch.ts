// The match that the tests of this folder start from: four players in Live Classic.
import type {
  LobbyInfo,
  MatchPlayer,
  MatchState,
  PartyState,
  RoundGuess,
  RoundResult,
} from '../../lib/partyTypes';
import type { GameSettings } from '../../lib/types';
import { TEST_MAPS } from '../../test/helpers';

export const START = Date.parse('2027-01-01T08:00:00Z'); // on the server's clock
export const iso = (ms: number) => new Date(ms).toISOString();

const SETTINGS: GameSettings = { movement: 'move', timeLimitS: 90, rounds: 5 };
const NAMES = ['Tūī', 'Kererū', 'Ruru', 'Weka'];

/** Players p1 to p4. The player at the screen is p1 unless a test says otherwise. */
export function player(n: number, overrides: Partial<MatchPlayer> = {}): MatchPlayer {
  return {
    playerId: `p${n}`,
    nickname: NAMES[n - 1] ?? `Player ${n}`,
    team: null,
    inMatch: true,
    left: false,
    hasGuessed: false,
    totalScore: 0,
    health: null,
    lives: null,
    eliminatedRound: null,
    place: null,
    ...overrides,
  };
}

export const PLAYERS = [player(1), player(2), player(3), player(4)];

/** A match in the guessing phase, with its deadline 30 s after START. */
export function matchState(overrides: Partial<MatchState> = {}): MatchState {
  const { matchId = 'm1', roundNo = 1 } = overrides;
  return {
    matchId,
    mode: 'classic',
    map: TEST_MAPS[1],
    settings: SETTINGS,
    status: 'active',
    phase: 'guessing',
    roundNo,
    totalRounds: 5,
    multiplier: 1,
    target: { panoId: `${matchId}-pano${roundNo}` },
    heading: 90,
    startedAt: iso(START - 63_000),
    deadline: iso(START + 30_000),
    phaseEndsAt: null,
    players: PLAYERS,
    teams: null,
    myGuess: null,
    iAmIn: true,
    result: null,
    winners: null,
    winningTeam: null,
    xpGained: null,
    ranked: null,
    ...overrides,
  };
}

const NOT_GUESSING = { target: null, heading: null, startedAt: null, deadline: null };

export function guessOf(n: number, score: number, distanceM: number | null): RoundGuess {
  return {
    playerId: `p${n}`,
    guess: distanceM === null ? null : { lat: -36.85 - n / 1000, lng: 174.76 + n / 1000 },
    distanceM,
    score,
    correct: null,
    lifeLost: null,
    livesLost: null,
    eliminated: false,
    damage: null,
  };
}

export function roundResult(overrides: Partial<RoundResult> = {}): RoundResult {
  return {
    roundNo: 1,
    actual: { lat: -36.85, lng: 174.76 },
    actualSuburb: null,
    guesses: [
      guessOf(1, 4_200, 840),
      guessOf(2, 4_900, 120),
      guessOf(3, 0, null),
      guessOf(4, 900, 3_200),
    ],
    damage: null,
    ...overrides,
  };
}

/** The results phase, which ends 8 s after START. */
export function resultsState(overrides: Partial<MatchState> = {}): MatchState {
  return matchState({
    ...NOT_GUESSING,
    phase: 'results',
    phaseEndsAt: iso(START + 8_000),
    players: [
      player(1, { totalScore: 9_100 }),
      player(2, { totalScore: 8_800 }),
      player(3, { totalScore: 1_000 }),
      player(4, { totalScore: 5_500 }),
    ],
    result: roundResult({ roundNo: overrides.roundNo ?? 1 }),
    ...overrides,
  });
}

/** The end of the match, which p2 has won. */
export function overState(overrides: Partial<MatchState> = {}): MatchState {
  return resultsState({
    phase: 'over',
    status: 'finished',
    phaseEndsAt: null,
    roundNo: 5,
    players: [
      player(1, { totalScore: 18_200, place: 2 }),
      player(2, { totalScore: 21_050, place: 1 }),
      player(3, { totalScore: 4_000, place: 4 }),
      player(4, { totalScore: 12_345, place: 3 }),
    ],
    winners: ['p2'],
    xpGained: 100,
    ...overrides,
  });
}

/** The lobby around a match, or with none once the host has gone back to it. */
export function partyWith(
  match: MatchState | null,
  {
    me = 'p1',
    host = 'p1',
    lobby = {},
  }: { me?: string; host?: string; lobby?: Partial<LobbyInfo> } = {},
): PartyState {
  return {
    lobby: {
      id: 'l1',
      code: 'ABC234',
      hostId: host,
      mode: match?.mode ?? 'classic',
      map: { ...TEST_MAPS[1], online: true },
      settings: SETTINGS,
      status: match ? 'in_match' : 'open',
      version: 1,
      hostAway: false,
      ranked: false,
      ...lobby,
    },
    members: [...PLAYERS, player(5, { nickname: 'Pīwakawaka' })].map(({ playerId, nickname }) => ({
      playerId,
      nickname,
      level: 1,
      team: null,
      ready: true,
      isHost: playerId === host,
      isMe: playerId === me,
      joinedAt: iso(START - 600_000),
    })),
    match,
    serverNow: iso(START),
  };
}
