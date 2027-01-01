import { describe, expect, it } from 'vitest';
import { levelProgress, xpForLevel } from './level';

describe('xpForLevel', () => {
  it.each([
    [1, 0],
    [2, 50],
    [3, 200],
    [4, 450],
  ])('starts level %i at %i XP', (level, xp) => {
    expect(xpForLevel(level)).toBe(xp);
  });
});

describe('levelProgress', () => {
  it.each([
    [0, { level: 1, into: 0, span: 50 }],
    [49, { level: 1, into: 49, span: 50 }],
    [50, { level: 2, into: 0, span: 150 }],
    [250, { level: 3, into: 50, span: 250 }],
  ])('places %i XP', (xp, progress) => {
    expect(levelProgress(xp)).toEqual(progress);
  });
});
