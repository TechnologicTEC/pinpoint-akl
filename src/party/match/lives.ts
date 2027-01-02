// The lives of Suburb Survival.
import type { RoundGuess, RoundResult } from '../../lib/partyTypes';

export const LIVES = 3;
const FARTHEST_FROM_ROUND = 6;

export function livesText(lives: number): string {
  if (lives === 0) return 'No lives';
  return lives === 1 ? '1 life' : `${lives} lives`;
}

const reach = ({ distanceM }: RoundGuess) => distanceM ?? Infinity; // no guess is the farthest

/**
 * Who lost a life for the farthest pin. The snapshot does not say why a life went, but the
 * farthest pin among those still in always costs one, so it is the farthest of those that did.
 */
export function farthestOf({ roundNo, guesses }: RoundResult): string[] {
  if (roundNo < FARTHEST_FROM_ROUND) return [];
  const lost = guesses.filter((guess) => guess.lifeLost);
  const farthest = Math.max(...lost.map(reach));
  return lost.filter((guess) => reach(guess) === farthest).map((guess) => guess.playerId);
}

/** What a guess cost: one for the wrong suburb or no pin, and one for the farthest pin. */
export function livesLost(result: RoundResult, guess: RoundGuess): number {
  if (!guess.lifeLost) return 0;
  return Number(!guess.correct) + Number(farthestOf(result).includes(guess.playerId));
}

/** 'a life' or '2 lives', for what was lost. */
export function lossText(lost: number): string {
  return lost === 1 ? 'a life' : livesText(lost);
}
