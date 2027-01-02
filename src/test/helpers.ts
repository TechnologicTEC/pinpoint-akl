import type { OnlineApi } from '../lib/onlineTypes';
import type { PartyApi } from '../lib/partyTypes';
import type { GameApi, MapInfo } from '../lib/types';

const unexpected = (method: string) => (): Promise<never> =>
  Promise.reject(new Error(`unexpected call to ${method}`));

/** A GameApi for tests: every method rejects unless the test supplies it. */
export function fakeApi(overrides: Partial<GameApi> = {}): GameApi {
  return {
    listMaps: unexpected('listMaps'),
    startGame: unexpected('startGame'),
    getGame: unexpected('getGame'),
    getRound: unexpected('getRound'),
    submitGuess: unexpected('submitGuess'),
    reportBadLocation: unexpected('reportBadLocation'),
    getSummary: unexpected('getSummary'),
    ...overrides,
  };
}

/** An OnlineApi for tests: every method rejects unless the test supplies it. */
export function fakeOnline(overrides: Partial<OnlineApi> = {}): OnlineApi {
  return {
    getProfile: unexpected('getProfile'),
    setNickname: unexpected('setNickname'),
    myGames: unexpected('myGames'),
    leaderboard: unexpected('leaderboard'),
    getDaily: unexpected('getDaily'),
    createChallenge: unexpected('createChallenge'),
    getChallenge: unexpected('getChallenge'),
    challengeResults: unexpected('challengeResults'),
    startStreak: unexpected('startStreak'),
    submitStreakGuess: unexpected('submitStreakGuess'),
    claimAdmin: unexpected('claimAdmin'),
    adminStatus: unexpected('adminStatus'),
    adminLoadSuburbs: unexpected('adminLoadSuburbs'),
    adminSaveChecked: unexpected('adminSaveChecked'),
    adminRecheck: unexpected('adminRecheck'),
    explorerProgress: unexpected('explorerProgress'),
    browseMaps: unexpected('browseMaps'),
    myMaps: unexpected('myMaps'),
    getMap: unexpected('getMap'),
    createMap: unexpected('createMap'),
    updateMap: unexpected('updateMap'),
    getMapDraft: unexpected('getMapDraft'),
    addMapPlace: unexpected('addMapPlace'),
    removeMapPlace: unexpected('removeMapPlace'),
    publishMap: unexpected('publishMap'),
    deleteMap: unexpected('deleteMap'),
    likeMap: unexpected('likeMap'),
    rankedEnqueue: unexpected('rankedEnqueue'),
    rankedStatus: unexpected('rankedStatus'),
    rankedCancel: unexpected('rankedCancel'),
    rankedBoard: unexpected('rankedBoard'),
    friendRequest: unexpected('friendRequest'),
    friendAnswer: unexpected('friendAnswer'),
    friendRemove: unexpected('friendRemove'),
    getFriends: unexpected('getFriends'),
    friendInvite: unexpected('friendInvite'),
    getInbox: unexpected('getInbox'),
    dismissInvite: unexpected('dismissInvite'),
    ...overrides,
  };
}

/**
 * A PartyApi for tests: every method rejects unless the test supplies it. Only subscribe and
 * subscribePlayer work, and they are never told anything.
 */
export function fakeParty(overrides: Partial<PartyApi> = {}): PartyApi {
  return {
    createLobby: unexpected('createLobby'),
    joinLobby: unexpected('joinLobby'),
    leaveLobby: unexpected('leaveLobby'),
    updateLobby: unexpected('updateLobby'),
    setReady: unexpected('setReady'),
    setTeam: unexpected('setTeam'),
    startMatch: unexpected('startMatch'),
    getState: unexpected('getState'),
    guess: unexpected('guess'),
    tick: unexpected('tick'),
    reportBad: unexpected('reportBad'),
    reportDown: unexpected('reportDown'),
    rematch: unexpected('rematch'),
    claimHost: unexpected('claimHost'),
    react: unexpected('react'),
    subscribe: () => () => {},
    subscribePlayer: () => () => {},
    ...overrides,
  };
}

/** A promise the test settles by hand, for asserting on in-between states. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const map = (
  slug: string,
  name: string,
  description: string,
  [south, west, north, east]: [number, number, number, number],
  locationCount: number,
): MapInfo => ({
  slug,
  name,
  description,
  bounds: { south, west, north, east },
  scaleM: 10_000,
  locationCount,
});

/** The nine official maps, with distinct counts so a test can tell the cards apart. */
export const TEST_MAPS: MapInfo[] = [
  map(
    'auckland',
    'All Auckland',
    'The whole region, coast to coast.',
    [-37.12, 174.45, -36.55, 175.2],
    120,
  ),
  map(
    'city-centre',
    'City Centre',
    'Downtown and the waterfront.',
    [-36.865, 174.745, -36.835, 174.785],
    14,
  ),
  map(
    'central',
    'Central Isthmus',
    'Villas, volcanoes and town centres.',
    [-36.94, 174.68, -36.83, 174.87],
    41,
  ),
  map(
    'north-shore',
    'North Shore',
    'Beaches and bays over the bridge.',
    [-36.83, 174.68, -36.68, 174.8],
    22,
  ),
  map('west', 'West', 'Out towards the ranges.', [-36.97, 174.5, -36.78, 174.7], 19),
  map('south', 'South', 'Māngere to Papakura.', [-37.12, 174.72, -36.92, 175.0], 27),
  map('east', 'East', 'Howick, Pakuranga and Botany.', [-36.95, 174.85, -36.84, 175.0], 16),
  map(
    'waiheke',
    'Waiheke and Gulf',
    'Island roads and vineyards.',
    [-36.85, 174.98, -36.75, 175.2],
    9,
  ),
  map(
    'north',
    'Hibiscus Coast and North',
    'Bays and back roads past Long Bay.',
    [-36.68, 174.45, -36.55, 174.86],
    17,
  ),
];
