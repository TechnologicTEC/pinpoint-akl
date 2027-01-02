import { formatDistance, formatScore } from '../lib/format';
import type { Badge } from '../lib/onlineTypes';
import { MAX_ROUND_SCORE, PERFECT_RADIUS_M } from '../lib/scoring';
import type { GameHandle, GameMode, GameSummary, GuessResult } from '../lib/types';
import { bearingDeg, compassPoint } from './bearing';

export const FINDING_STREET = 'Finding your street…';
export const ANSWERED_ELSEWHERE = 'This round was answered in another tab';

const MODE_NAMES: Record<GameMode, string> = {
  classic: 'Solo game',
  daily: 'Daily challenge',
  challenge: 'Challenge',
  streak: 'Suburb Streak',
};

/** What the game on screen is. A game kept in the browser has no mode: it is always a solo game. */
export function gameName(game: GameHandle | null): string {
  return game ? MODE_NAMES[game.mode ?? 'classic'] : 'Game';
}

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

/** 'New badge: First game.' for each. */
export function describeBadges(badges: Badge[]): string[] {
  return badges.map(({ name }) => `New badge: ${name}.`);
}

/** 'Medals this game: gold in Ponsonby, bronze in Epsom' */
export function describeMedals(medals: NonNullable<GameSummary['medals']>): string {
  const each = medals.map(({ suburbName, medal }) => `${medal} in ${suburbName}`);
  return `Medals this game: ${each.join(', ')}`;
}

/**
 * The end of the game and what it earned, for a screen reader: 'Final score: 5,903 out of 25,000.
 * New badge: First game. Medals this game: silver in Epsom.'
 */
export function describeFinalScore(summary: GameSummary): string {
  const { rounds, totalScore, newBadges = [], medals = [] } = summary;
  const most = rounds.length * MAX_ROUND_SCORE;
  return [
    `Final score: ${formatScore(totalScore)} out of ${formatScore(most)}.`,
    ...describeBadges(newBadges),
    ...(medals.length > 0 ? [`${describeMedals(medals)}.`] : []),
  ].join(' ');
}
