import type { Badge, StreakResult } from '../../lib/onlineTypes';
import { describeBadges } from '../text';

export const NO_STREET =
  'Street View has nothing to show here. Pin your best guess, or leave the game.';

/** 'Yes, Ponsonby.' */
export function verdictText({ correct, actualSuburb: { name } }: StreakResult): string {
  return correct ? `Yes, ${name}.` : `No. That was ${name}.`;
}

/** Where a wrong pin is, or null for a right one. */
export function pinText({ correct, guessSuburb }: StreakResult): string | null {
  if (correct) return null;
  return guessSuburb ? `Your pin is in ${guessSuburb.name}.` : 'Your pin isn’t in any suburb.';
}

/** The answer in one breath, for a screen reader. */
export function describeAnswer(result: StreakResult): string {
  return [verdictText(result), pinText(result)].filter(Boolean).join(' ');
}

/** The end of the game, with the badges it earned once they are known, for a screen reader. */
export function describeEnding(
  result: StreakResult | null,
  streak: number,
  newBadges: Badge[] = [],
): string {
  return [
    ...(result ? [describeAnswer(result)] : []),
    `Final streak: ${streak}.`,
    ...describeBadges(newBadges),
  ].join(' ');
}
