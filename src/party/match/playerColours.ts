import type { MatchState } from '../../lib/partyTypes';

// From src/ui/theme.css. A lobby holds ten players, so the last two share with the first two.
const TOKENS = [
  '--color-player-1',
  '--color-player-2',
  '--color-player-3',
  '--color-player-4',
  '--color-player-5',
  '--color-player-6',
  '--color-player-7',
  '--color-player-8',
];

const tokenFor = (index: number) => TOKENS[index % TOKENS.length];

/** A player's colour, for a style. */
export function colourFor(index: number): string {
  return `var(${tokenFor(index)})`;
}

/** The same as a plain value, for a map: Google draws on a canvas, where a token means nothing. */
export function mapColourFor(index: number): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(tokenFor(index));
  return value.trim() || colourFor(index);
}

/** Where a player stands in the match's own order, which decides their colour. */
export function indexOfPlayer(match: MatchState, playerId: string): number {
  return match.players.findIndex((player) => player.playerId === playerId);
}
