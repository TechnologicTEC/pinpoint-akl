// What the tests of this folder have the server answer.
import type { RankedEntry, RankedStatus } from '../../lib/onlineTypes';

/** A player who is not in the queue, unless a test says otherwise. */
export function rankedStatus(overrides: Partial<RankedStatus> = {}): RankedStatus {
  return {
    status: 'idle',
    rating: 1_016,
    division: 'silver',
    played: 3,
    waitedS: null,
    gap: null,
    code: null,
    serverNow: '2027-01-01T08:00:00Z',
    ...overrides,
  };
}

export const waiting = (waitedS = 0, gap: number | null = 100) =>
  rankedStatus({ status: 'waiting', waitedS, gap });
export const matched = (code = 'ABC234') => rankedStatus({ status: 'matched', code });

export function rankedEntry(overrides: Partial<RankedEntry> = {}): RankedEntry {
  return {
    rank: 1,
    playerId: 'p1',
    nickname: 'Kākā',
    rating: 1_320,
    division: 'platinum',
    played: 9,
    won: 7,
    isMe: false,
    ...overrides,
  };
}
