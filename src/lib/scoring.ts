export const MAX_ROUND_SCORE = 5000;
export const PERFECT_RADIUS_M = 15;

const DECAY = 10;

/**
 * Round score for a guess `distanceM` metres from the target, on a map whose
 * bounds diagonal is `scaleM` metres: round(5000 × e^(−10 × max(0, d − 15) ÷ scale)).
 * No guess (`null`) scores 0, and so does a distance that is not a number.
 */
export function scoreForDistance(distanceM: number | null, scaleM: number): number {
  if (!Number.isFinite(scaleM) || scaleM <= 0) {
    throw new RangeError(`scaleM must be a positive finite number, got ${scaleM}`);
  }
  if (distanceM === null || Number.isNaN(distanceM)) return 0;
  const beyondPerfect = Math.max(0, distanceM - PERFECT_RADIUS_M);
  return Math.round(MAX_ROUND_SCORE * Math.exp((-DECAY * beyondPerfect) / scaleM));
}
