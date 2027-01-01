// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fixtures from './scoring.fixtures.json';
import { MAX_ROUND_SCORE, PERFECT_RADIUS_M, scoreForDistance } from './scoring';

describe('scoreForDistance', () => {
  it('exposes the rule constants', () => {
    expect(MAX_ROUND_SCORE).toBe(5000);
    expect(PERFECT_RADIUS_M).toBe(15);
  });

  it('has fixtures to check', () => {
    expect(fixtures.length).toBeGreaterThan(0);
    for (const { cases } of fixtures) expect(cases.length).toBeGreaterThan(0);
  });

  for (const { scaleM, cases } of fixtures) {
    it.each(cases)(`scores %d m as %d on a ${scaleM} m scale`, (distanceM, score) => {
      expect(scoreForDistance(distanceM, scaleM)).toBe(score);
    });
  }

  it('scores no guess as zero', () => {
    expect(scoreForDistance(null, 80000)).toBe(0);
  });

  it('scores a distance that is not a number as zero', () => {
    expect(scoreForDistance(NaN, 80000)).toBe(0);
  });

  it('treats a negative distance as a perfect guess', () => {
    expect(scoreForDistance(-5, 80000)).toBe(5000);
  });

  it('scores an infinite distance as zero', () => {
    expect(scoreForDistance(Infinity, 80000)).toBe(0);
  });

  it('rejects a scale that is not a positive finite number', () => {
    expect(() => scoreForDistance(100, 0)).toThrow(RangeError);
    expect(() => scoreForDistance(100, -1)).toThrow(RangeError);
    expect(() => scoreForDistance(100, NaN)).toThrow(RangeError);
    expect(() => scoreForDistance(100, Infinity)).toThrow(RangeError);
    expect(() => scoreForDistance(null, 0)).toThrow(RangeError);
  });
});
