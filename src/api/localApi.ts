import { OFFICIAL_MAPS, getMap, seedsForMap } from '../data/maps';
import { haversineM } from '../lib/geo';
import { createRng, pickN } from '../lib/rng';
import { scoreForDistance } from '../lib/scoring';
import {
  GameError,
  type GameApi,
  type GameHandle,
  type GameSettings,
  type GuessResult,
  type LatLng,
  type MapInfo,
  type Movement,
  type RoundInfo,
} from '../lib/types';

export type LocalApiDeps = {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  now: () => number; // epoch ms
  random: () => number; // [0, 1)
};

export const STORAGE_KEY = 'pinpoint.games.v1';

const MAX_SAVED_GAMES = 20;
const LATE_GRACE_MS = 2000;
const MOVEMENTS: readonly Movement[] = ['move', 'nomove', 'nmpz'];
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ID_LENGTH = 10;

// What a saved game looks like. Times are epoch milliseconds.
type SavedOutcome = {
  actual: LatLng;
  guess: LatLng | null;
  distanceM: number | null;
  score: number;
};

type SavedRound = {
  seedId: string;
  position: LatLng;
  heading: number;
  startedAt: number | null; // stamped when the round is first fetched
  outcome: SavedOutcome | null; // null until the round is answered
};

type SavedGame = {
  gameId: string;
  mapSlug: string;
  settings: GameSettings;
  rounds: SavedRound[];
  badSeedIds: string[]; // seeds reported as bad in this game: never dealt to it again
  finishedAt: number | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isWholeNumberIn(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isPosition(value: unknown): value is LatLng {
  return (
    isRecord(value) &&
    typeof value.lat === 'number' &&
    typeof value.lng === 'number' &&
    Math.abs(value.lat) <= 90 &&
    Math.abs(value.lng) <= 180
  );
}

function isSettings(value: unknown): value is GameSettings {
  return (
    isRecord(value) &&
    MOVEMENTS.includes(value.movement as Movement) &&
    isWholeNumberIn(value.rounds, 1, 10) &&
    (value.timeLimitS === null || isWholeNumberIn(value.timeLimitS, 10, 600))
  );
}

function isTimeOrNull(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isSavedOutcome(value: unknown): value is SavedOutcome {
  return (
    isRecord(value) &&
    isPosition(value.actual) &&
    (value.guess === null || isPosition(value.guess)) &&
    (value.distanceM === null || typeof value.distanceM === 'number') &&
    typeof value.score === 'number'
  );
}

function isSavedRound(value: unknown): value is SavedRound {
  return (
    isRecord(value) &&
    typeof value.seedId === 'string' &&
    isPosition(value.position) &&
    typeof value.heading === 'number' &&
    isTimeOrNull(value.startedAt) &&
    (value.outcome === null || isSavedOutcome(value.outcome))
  );
}

function isSavedGame(value: unknown): value is SavedGame {
  if (!isRecord(value)) return false;
  const { gameId, mapSlug, settings, rounds, badSeedIds, finishedAt } = value;
  if (typeof gameId !== 'string' || typeof mapSlug !== 'string' || !getMap(mapSlug)) return false;
  if (!isSettings(settings) || !isTimeOrNull(finishedAt)) return false;
  if (!Array.isArray(rounds) || rounds.length !== settings.rounds) return false;
  if (!rounds.every(isSavedRound)) return false;
  if (!Array.isArray(badSeedIds) || !badSeedIds.every((id) => typeof id === 'string')) return false;
  // A game has a finish time exactly when every round is answered.
  return (finishedAt !== null) === rounds.every((round) => round.outcome !== null);
}

/** The games in a stored string. Anything that is not a saved game is left out. */
function parseGames(text: string | null): SavedGame[] {
  if (text === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  return Array.isArray(parsed) ? parsed.filter(isSavedGame) : [];
}

function copyPosition(position: LatLng): LatLng {
  return { lat: position.lat, lng: position.lng };
}

function toIso(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

function randomHeading(rng: () => number): number {
  return Math.floor(rng() * 360);
}

function newGameId(random: () => number): string {
  let id = '';
  for (let i = 0; i < ID_LENGTH; i += 1) {
    id += ID_ALPHABET.charAt(Math.floor(random() * ID_ALPHABET.length));
  }
  return id;
}

function mapOf(game: SavedGame): MapInfo {
  // isSavedGame and startGame only let through games whose map exists.
  return getMap(game.mapSlug)!;
}

function handleOf(game: SavedGame): GameHandle {
  return { gameId: game.gameId, map: mapOf(game), settings: { ...game.settings } };
}

/** Index of the round being played, or -1 when every round is answered. */
function currentIndex(game: SavedGame): number {
  return game.rounds.findIndex((round) => round.outcome === null);
}

/** The results of the answered rounds, in order, each with the running total. */
function resultsOf(game: SavedGame): GuessResult[] {
  const results: GuessResult[] = [];
  let totalScore = 0;
  game.rounds.forEach((round, index) => {
    const { outcome } = round;
    if (!outcome) return;
    totalScore += outcome.score;
    results.push({
      roundNo: index + 1,
      actual: copyPosition(outcome.actual),
      guess: outcome.guess ? copyPosition(outcome.guess) : null,
      distanceM: outcome.distanceM,
      score: outcome.score,
      totalScore,
      finished: index === game.rounds.length - 1,
    });
  });
  return results;
}

function totalScoreOf(game: SavedGame): number {
  return game.rounds.reduce((sum, round) => sum + (round.outcome?.score ?? 0), 0);
}

function deadlineOf(game: SavedGame, startedAt: number): number | null {
  const { timeLimitS } = game.settings;
  return timeLimitS === null ? null : startedAt + timeLimitS * 1000;
}

/** Round `index` as the player sees it. The round must have been started. */
function roundInfoOf(game: SavedGame, index: number, startedAt: number): RoundInfo {
  const round = game.rounds[index];
  const deadline = deadlineOf(game, startedAt);
  return {
    roundNo: index + 1,
    totalRounds: game.rounds.length,
    target: copyPosition(round.position),
    heading: round.heading,
    startedAt: toIso(startedAt),
    deadline: deadline === null ? null : toIso(deadline),
    totalScore: totalScoreOf(game),
  };
}

/**
 * The game backend that runs in the browser: it deals rounds from the bundled seed set, scores
 * guesses and saves games to `storage`, so that a refresh resumes the game. When the storage
 * cannot be read or written, games live in memory for as long as this instance does.
 */
export function createLocalApi({ storage, now, random }: LocalApiDeps): GameApi {
  // The last list of games this instance read or wrote.
  let memory: SavedGame[] = [];
  // True while the storage is failing: `memory` is then the only full copy.
  let storageFailed = false;

  function loadGames(): SavedGame[] {
    if (!storageFailed) {
      try {
        memory = parseGames(storage.getItem(STORAGE_KEY));
      } catch {
        storageFailed = true;
      }
    }
    return memory;
  }

  function saveGames(games: SavedGame[]): void {
    memory = games;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(games));
      storageFailed = false;
    } catch {
      storageFailed = true;
    }
  }

  /** The saved games and the one with this id, which must exist. */
  function findGame(gameId: string): { games: SavedGame[]; game: SavedGame } {
    const games = loadGames();
    const game = games.find((candidate) => candidate.gameId === gameId);
    if (!game) throw new GameError('unknown_game');
    return { games, game };
  }

  /** As `findGame`, with the index of round `roundNo`, which must be the one being played. */
  function findCurrentRound(
    gameId: string,
    roundNo: number,
  ): { games: SavedGame[]; game: SavedGame; index: number } {
    const found = findGame(gameId);
    const index = currentIndex(found.game);
    if (index === -1) throw new GameError('game_finished');
    if (roundNo !== index + 1) throw new GameError('wrong_round');
    return { ...found, index };
  }

  return {
    async listMaps() {
      return [...OFFICIAL_MAPS];
    },

    // Challenges belong to the server backend: the challenge slug is not used here.
    async startGame(mapSlug, settings) {
      const map = getMap(mapSlug);
      if (!map) throw new GameError('unknown_map');
      if (!isSettings(settings)) throw new GameError('invalid_settings');
      const seeds = seedsForMap(mapSlug);
      if (seeds.length < settings.rounds) throw new GameError('no_locations');

      const gameId = newGameId(random);
      // The game's own generator, seeded by its id: it deals the locations and the headings.
      const rng = createRng(gameId);
      const game: SavedGame = {
        gameId,
        mapSlug,
        settings: {
          movement: settings.movement,
          timeLimitS: settings.timeLimitS,
          rounds: settings.rounds,
        },
        rounds: pickN(seeds, settings.rounds, rng).map((seed) => ({
          seedId: seed.id,
          position: { lat: seed.lat, lng: seed.lng },
          heading: randomHeading(rng),
          startedAt: null,
          outcome: null,
        })),
        badSeedIds: [],
        finishedAt: null,
      };

      const others = loadGames().filter((saved) => saved.gameId !== gameId);
      saveGames([...others, game].slice(-MAX_SAVED_GAMES));
      return handleOf(game);
    },

    async getGame(gameId) {
      const { game } = findGame(gameId);
      return { ...handleOf(game), status: game.finishedAt === null ? 'active' : 'finished' };
    },

    async getRound(gameId) {
      const { games, game } = findGame(gameId);
      const index = currentIndex(game);
      if (index === -1) throw new GameError('game_finished');

      const round = game.rounds[index];
      if (round.startedAt === null) {
        round.startedAt = now();
        saveGames(games);
      }
      return roundInfoOf(game, index, round.startedAt);
    },

    async submitGuess(gameId, roundNo, guess, resolvedActual) {
      const { games, game, index } = findCurrentRound(gameId, roundNo);
      const round = game.rounds[index];
      const time = now();
      // A round that was never fetched starts now, so it cannot be late.
      const deadline = deadlineOf(game, round.startedAt ?? time);
      const late = deadline !== null && time > deadline + LATE_GRACE_MS;

      const actual = copyPosition(isPosition(resolvedActual) ? resolvedActual : round.position);
      const counted = !late && isPosition(guess) ? copyPosition(guess) : null;
      const distanceM = counted ? haversineM(actual, counted) : null;
      round.startedAt ??= time;
      round.outcome = {
        actual,
        guess: counted,
        distanceM,
        score: scoreForDistance(distanceM, mapOf(game).scaleM),
      };
      if (currentIndex(game) === -1) game.finishedAt = time;
      saveGames(games);

      return resultsOf(game)[index];
    },

    async reportBadLocation(gameId, roundNo) {
      const { games, game, index } = findCurrentRound(gameId, roundNo);
      const round = game.rounds[index];
      const used = new Set([...game.badSeedIds, ...game.rounds.map((dealt) => dealt.seedId)]);
      const unused = seedsForMap(game.mapSlug).filter((seed) => !used.has(seed.id));
      if (unused.length === 0) throw new GameError('no_locations');

      // A generator of its own for each swap, so that a swap is as repeatable as the deal.
      const rng = createRng(`${game.gameId}:${game.badSeedIds.length}`);
      const [seed] = pickN(unused, 1, rng);
      const startedAt = now();
      game.badSeedIds.push(round.seedId);
      game.rounds[index] = {
        seedId: seed.id,
        position: { lat: seed.lat, lng: seed.lng },
        heading: randomHeading(rng),
        startedAt,
        outcome: null,
      };
      saveGames(games);

      return roundInfoOf(game, index, startedAt);
    },

    async getSummary(gameId) {
      const { game } = findGame(gameId);
      if (game.finishedAt === null) throw new GameError('game_not_finished');
      return {
        ...handleOf(game),
        totalScore: totalScoreOf(game),
        rounds: resultsOf(game),
        finishedAt: toIso(game.finishedAt),
      };
    },
  };
}
