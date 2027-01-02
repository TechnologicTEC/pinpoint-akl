// The lobby that the tests of this folder start from.
import type { LobbyInfo, Member, PartyState } from '../../lib/partyTypes';
import { TEST_MAPS } from '../../test/helpers';

export function member(n: number, overrides: Partial<Member> = {}): Member {
  return {
    playerId: `p${n}`,
    nickname: `Player ${n}`,
    level: n,
    team: null,
    ready: true,
    isHost: false,
    isMe: false,
    joinedAt: `2027-01-01T08:00:${String(n).padStart(2, '0')}Z`,
    ...overrides,
  };
}

/** The player is the host. */
export const AS_HOST = [
  member(1, { nickname: 'Tūī', isHost: true, isMe: true }),
  member(2, { nickname: 'Kererū' }),
];

/** Somebody else is. */
export const AS_GUEST = [
  member(1, { nickname: 'Tūī', isHost: true }),
  member(2, { nickname: 'Kererū', isMe: true }),
];

export function partyState({
  lobby = {},
  members = AS_HOST,
  match = null,
}: {
  lobby?: Partial<LobbyInfo>;
  members?: PartyState['members'];
  match?: PartyState['match'];
} = {}): PartyState {
  return {
    lobby: {
      id: 'l1',
      code: 'ABC234',
      hostId: 'p1',
      mode: 'classic',
      map: { ...TEST_MAPS[0], online: true },
      settings: { movement: 'move', timeLimitS: 90, rounds: 5 },
      status: 'open',
      version: 1,
      hostAway: false,
      ranked: false,
      ...lobby,
    },
    members,
    match,
    serverNow: '2027-01-01T08:01:00Z',
  };
}
