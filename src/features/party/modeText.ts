// The words of live multiplayer: what the modes are called and how they go, why a match cannot
// start and what went wrong.
import { MODE_LIMITS, type PartyMode, type PartyState } from '../../lib/partyTypes';
import type { GameErrorCode } from '../../lib/types';

export const MODE_NAMES: Record<PartyMode, string> = {
  classic: 'Live Classic',
  duel: 'Duel',
  team_duel: 'Team Duel',
  last_standing: 'Last One Standing',
  survival: 'Suburb Survival',
};

export const MODE_RULES: Record<PartyMode, string> = {
  classic: 'Everyone plays the same streets, round by round. The highest total wins.',
  duel:
    'Two players start with 6,000 health each, and the lower score in a round costs health. ' +
    'The first guess puts the other player on a short countdown, and later rounds hit harder.',
  team_duel:
    'Two teams start with 6,000 health each, and a team scores as well as its best guess. ' +
    'The lower score in a round costs that team health, the first guess puts everyone else on a ' +
    'short countdown, and later rounds hit harder.',
  last_standing:
    'Each round the lowest scorer is out, or the lowest two while more than six remain, and ' +
    'a level score goes against the later guess. The last player in wins.',
  survival:
    'You have three lives, and a pin outside the right suburb, or no pin at all, costs one. ' +
    'From round 6 the farthest pin costs a life too, the closest pin survives a round that would ' +
    'put everyone out, and the last player in wins.',
};

/** Why the host cannot start a match with the players there are, or null when they can. */
export function startBlocker({ lobby, members }: PartyState): string | null {
  const { min, max } = MODE_LIMITS[lobby.mode];
  const name = MODE_NAMES[lobby.mode];
  const count = members.length;

  if (count < min || count > max) {
    if (min === max) return `${name} needs exactly ${min} players.`;
    return count < min
      ? `${name} needs at least ${min} players.`
      : `${name} takes at most ${max} players.`;
  }
  if (lobby.mode === 'team_duel' && ![1, 2].every((team) => members.some((m) => m.team === team))) {
    return 'Each team needs a player.';
  }
  return null;
}

const ERRORS: Partial<Record<GameErrorCode | 'unexpected', string>> = {
  not_host: 'Only the host can do that.',
  match_running: 'A match is already running.',
  not_enough_players: 'There aren’t enough players for this mode.',
  too_many_players: 'There are too many players for this mode.',
  bad_teams: 'Each team needs a player.',
  lobby_full: 'That party is full.',
  no_locations: 'That map isn’t ready for online play yet.',
  unknown_map: 'That map can’t be played any more. Choose another one.',
  rate_limited: 'Slow down a moment.',
  server_full:
    'The game server is full just now, so nothing new can be started or added. Try again later.',
  unknown_player: 'That player can’t be found.',
  too_many_friends: 'The most friends a player can have is 100.',
  invalid_name:
    'That name or description can’t be used. ' +
    'Names have 3 to 40 letters, numbers, spaces and simple punctuation.',
  invalid_place: 'That spot can’t be used. Pick one inside Auckland.',
  place_too_close: 'That’s within 30 m of another place on this map.',
  map_full: 'This map is full: 500 places is the most it can hold.',
  not_enough_places: 'A map needs five working places before it can be published.',
  map_published: 'Take the map off the list before you change it.',
  server_unavailable: 'The game server can’t be reached. Check your connection.',
};

/** While the server does not answer, in the lobby and in a match. */
export const SERVER_LOST = 'The game server can’t be reached. Trying again…';
/** Where the server answers but its live channel is blocked, as on some office networks. */
export const NO_LIVE_UPDATES =
  'Live updates aren’t getting through, so changes may take a few seconds to show.';

/** What to tell the player when the server would not do something. */
export function actionErrorText(code: GameErrorCode | 'unexpected'): string {
  return ERRORS[code] ?? 'That didn’t work. Try again.';
}
