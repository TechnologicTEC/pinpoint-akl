import { describe, expect, it } from 'vitest';
import type { GameSummary, GuessResult } from '../lib/types';
import { describeFinalScore, describeResult, formatPoints } from './text';

const result: GuessResult = {
  roundNo: 1,
  actual: { lat: -36.85, lng: 174.76 },
  guess: { lat: -36.88, lng: 174.76 },
  distanceM: 3336,
  score: 2000,
  totalScore: 2000,
  finished: false,
};
const onTheSpot: GuessResult = { ...result, guess: result.actual, distanceM: 0, score: 5000 };
const noGuess: GuessResult = { ...result, guess: null, distanceM: null, score: 0 };

describe('formatPoints', () => {
  it.each([
    [0, '0 points'],
    [1, '1 point'],
    [3412, '3,412 points'],
  ])('writes %d as %j', (score, text) => {
    expect(formatPoints(score)).toBe(text);
  });
});

describe('describeResult', () => {
  it.each([
    [result, false, 'The place was 3.3 km north of your pin. 2,000 points.'],
    [result, true, 'The clock ran out. The place was 3.3 km north of your pin. 2,000 points.'],
    [onTheSpot, false, 'Right on the spot. 5,000 points.'],
    [noGuess, true, 'The clock ran out. No guess was made. 0 points.'],
  ])('puts a result into words', (given, timedOut, text) => {
    expect(describeResult(given, timedOut)).toBe(text);
  });
});

describe('describeFinalScore', () => {
  const summary = { rounds: [result, result], totalScore: 4_000 } as GameSummary;

  it('has the score alone when the game earned nothing more', () => {
    expect(describeFinalScore(summary)).toBe('Final score: 4,000 out of 10,000.');
    expect(describeFinalScore({ ...summary, newBadges: [], medals: [] })).toBe(
      'Final score: 4,000 out of 10,000.',
    );
  });

  it('has the new badges and the medals too', () => {
    const newBadges = ['First game', 'Big game'].map((name) => ({ slug: name, name, description: '' }));
    const medals: GameSummary['medals'] = [
      { suburbName: 'Ponsonby', medal: 'gold' },
      { suburbName: 'Epsom', medal: 'bronze' },
    ];
    expect(describeFinalScore({ ...summary, newBadges, medals })).toBe(
      'Final score: 4,000 out of 10,000. New badge: First game. New badge: Big game. ' +
        'Medals this game: gold in Ponsonby, bronze in Epsom.',
    );
  });
});
