// The lives of Suburb Survival.
import type { MatchState, RoundGuess } from '../../lib/partyTypes';

export const LIVES = 3;
const FARTHEST_FROM_ROUND = 6;

export function livesText(lives: number): string {
  if (lives === 0) return 'No lives';
  return lives === 1 ? '1 life' : `${lives} lives`;
}

/**
 * Whether the round would have put everyone out and this player was let off. Nobody else who is
 * still in can be wrong and lose nothing.
 */
export function isSpared(match: MatchState, { playerId, correct, livesLost }: RoundGuess): boolean {
  const player = match.players.find((each) => each.playerId === playerId);
  return correct === false && livesLost === 0 && player?.left === false;
}

const reach = ({ distanceM }: RoundGuess) => distanceM ?? Infinity; // no guess is the farthest

/**
 * Whose pin was the farthest, from the round in which that costs a life. The snapshot does not say,
 * but the farthest pin among those still in always costs one, unless its player is spared.
 */
export function farthestOf(match: MatchState): string[] {
  const { result } = match;
  if (!result || result.roundNo < FARTHEST_FROM_ROUND) return [];
  const charged = result.guesses.filter((guess) => guess.lifeLost || isSpared(match, guess));
  const farthest = Math.max(...charged.map(reach));
  return charged.filter((guess) => reach(guess) === farthest).map((guess) => guess.playerId);
}

/** 'a life' or '2 lives', for what was lost. */
export function lossText(lost: number): string {
  return lost === 1 ? 'a life' : livesText(lost);
}
