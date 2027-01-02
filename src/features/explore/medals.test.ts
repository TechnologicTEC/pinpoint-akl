import { describe, expect, it } from 'vitest';
import { describeSuburb, MEDAL_FROM, medalFor, nextMedal, tally } from './medals';

describe('medalFor', () => {
  it.each([
    [0, null],
    [2499, null],
    [2500, 'bronze'],
    [3999, 'bronze'],
    [4000, 'silver'],
    [4749, 'silver'],
    [4750, 'gold'],
    [5000, 'gold'],
  ])('%i is %s', (score, medal) => {
    expect(medalFor(score)).toBe(medal);
  });

  it('keeps the scores the server uses', () => {
    expect(MEDAL_FROM).toEqual({ bronze: 2500, silver: 4000, gold: 4750 });
  });
});

describe('nextMedal', () => {
  it.each([
    [0, { medal: 'bronze', from: 2500 }],
    [2499, { medal: 'bronze', from: 2500 }],
    [2500, { medal: 'silver', from: 4000 }],
    [4000, { medal: 'gold', from: 4750 }],
    [4750, null],
  ])('after %i comes %o', (score, next) => {
    expect(nextMedal(score)).toEqual(next);
  });
});

describe('tally', () => {
  it('counts the suburbs found out of those playable, and a medal in one that no longer is', () => {
    expect(
      tally({
        suburbs: [
          { suburbId: 'a', bestScore: 4900 },
          { suburbId: 'b', bestScore: 2600 },
          { suburbId: 'c', bestScore: 2499 },
          { suburbId: 'gone', bestScore: 4100 },
        ],
        available: ['a', 'b', 'c', 'd', 'e'],
      }),
    ).toEqual({ found: 2, total: 5, gold: 1, silver: 1, bronze: 1 });
  });

  it('is all noughts for a new player', () => {
    expect(tally({ suburbs: [], available: ['a'] })).toEqual({
      found: 0,
      total: 1,
      gold: 0,
      silver: 0,
      bronze: 0,
    });
  });
});

describe('describeSuburb', () => {
  it.each([
    [4120, true, 'Ponsonby: best 4,120, silver. Gold needs 4,750.'],
    [2500, true, 'Ponsonby: best 2,500, bronze. Silver needs 4,000.'],
    [1900, true, 'Ponsonby: best 1,900, no medal yet. Bronze needs 2,500.'],
    [null, true, 'Ponsonby: no score yet. Bronze needs 2,500.'],
    [4750, true, 'Ponsonby: best 4,750, gold.'],
    [4120, false, 'Ponsonby: best 4,120, silver. It can’t be played right now.'],
    [null, false, 'Ponsonby can’t be played yet.'],
  ])('with a best of %s and playable %s says “%s”', (best, playable, text) => {
    expect(describeSuburb({ name: 'Ponsonby', best, playable })).toBe(text);
  });
});
