import { formatDistance, formatScore } from '../lib/format';
import { PERFECT_RADIUS_M } from '../lib/scoring';
import type { GuessResult } from '../lib/types';
import { bearingDeg, compassPoint } from './bearing';

/** '3,412 points'. */
export function formatPoints(score: number): string {
  return `${formatScore(score)} ${score === 1 ? 'point' : 'points'}`;
}

/** The direction from the pin to the place, or null with no pin or one so close that it has none. */
export function bearingFromPin({ guess, actual, distanceM }: GuessResult): number | null {
  if (!guess || distanceM === null || distanceM <= PERFECT_RADIUS_M) return null;
  return bearingDeg(guess, actual);
}

/** Where the place was: 'north-east of your pin'. */
export function placeText(result: GuessResult): string {
  const bearing = bearingFromPin(result);
  return bearing === null ? 'Right on the spot' : `${compassPoint(bearing).name} of your pin`;
}

function describePlace(result: GuessResult): string {
  if (result.distanceM === null) return 'No guess was made';
  if (bearingFromPin(result) === null) return placeText(result);
  return `The place was ${formatDistance(result.distanceM)} ${placeText(result)}`;
}

/** The result in one breath, for a screen reader. */
export function describeResult(result: GuessResult, timedOut: boolean): string {
  const clock = timedOut ? 'The clock ran out. ' : '';
  return `${clock}${describePlace(result)}. ${formatPoints(result.score)}.`;
}
