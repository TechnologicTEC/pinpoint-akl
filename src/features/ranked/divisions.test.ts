import { describe, expect, it } from 'vitest';
import { divisionAt, DIVISIONS, nextDivision } from './divisions';

describe('divisions', () => {
  it('are five, from the lowest up', () => {
    expect(DIVISIONS.map(({ slug, name, from }) => [slug, name, from])).toEqual([
      ['bronze', 'Bronze', 0],
      ['silver', 'Silver', 900],
      ['gold', 'Gold', 1_100],
      ['platinum', 'Platinum', 1_300],
      ['diamond', 'Diamond', 1_500],
    ]);
  });

  it.each([
    [100, 'bronze'],
    [899, 'bronze'],
    [900, 'silver'],
    [1_099, 'silver'],
    [1_100, 'gold'],
    [1_300, 'platinum'],
    [1_499, 'platinum'],
    [1_500, 'diamond'],
  ])('%i is in %s', (rating, slug) => {
    expect(divisionAt(rating).slug).toBe(slug);
  });

  it.each([
    [100, { name: 'Silver', pointsAway: 800 }],
    [1_016, { name: 'Gold', pointsAway: 84 }],
    [1_099, { name: 'Gold', pointsAway: 1 }],
    [1_100, { name: 'Platinum', pointsAway: 200 }],
    [1_500, null],
    [2_000, null],
  ])('from %i the next is %j', (rating, next) => {
    expect(nextDivision(rating)).toEqual(next);
  });
});
