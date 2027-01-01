// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRng, pickN } from './rng';

function seq(rng: () => number, count: number): number[] {
  return Array.from({ length: count }, () => rng());
}

describe('createRng', () => {
  it('repeats the same sequence for the same seed', () => {
    expect(seq(createRng('a'), 5)).toEqual(seq(createRng('a'), 5));
    expect(seq(createRng(42), 5)).toEqual(seq(createRng(42), 5));
  });

  it('gives different sequences for different seeds', () => {
    expect(seq(createRng('a'), 5)).not.toEqual(seq(createRng('b'), 5));
    expect(seq(createRng(1), 5)).not.toEqual(seq(createRng(2), 5));
  });

  it('tells fractional number seeds apart', () => {
    expect(seq(createRng(0.25), 5)).not.toEqual(seq(createRng(0.75), 5));
  });

  it('stays within [0, 1)', () => {
    for (const value of seq(createRng('range'), 1000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('does not repeat a value straight away', () => {
    expect(new Set(seq(createRng('spread'), 100)).size).toBe(100);
  });
});

describe('pickN', () => {
  it('picks n distinct items from the input', () => {
    const items = [1, 2, 3, 4, 5, 6];
    const picked = pickN(items, 4, createRng(1));
    expect(picked).toHaveLength(4);
    expect(new Set(picked).size).toBe(4);
    for (const item of picked) expect(items).toContain(item);
  });

  it('leaves the input untouched', () => {
    const items = [1, 2, 3, 4, 5, 6];
    pickN(items, 4, createRng(1));
    expect(items).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('makes the same pick for the same seed', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(pickN(items, 5, createRng('daily'))).toEqual(pickN(items, 5, createRng('daily')));
  });

  it('can pick every item or none', () => {
    const items = [1, 2, 3];
    expect([...pickN(items, 3, createRng(7))].sort()).toEqual([1, 2, 3]);
    expect(pickN(items, 0, createRng(7))).toEqual([]);
  });

  it('reaches every item over many seeds', () => {
    const seen = new Set<number>();
    for (let seed = 0; seed < 200; seed += 1) {
      for (const item of pickN([1, 2, 3, 4, 5, 6], 2, createRng(seed))) seen.add(item);
    }
    expect(seen.size).toBe(6);
  });

  it('rejects a count it cannot satisfy', () => {
    expect(() => pickN([1, 2], 3, createRng(1))).toThrow(RangeError);
    expect(() => pickN([1, 2], -1, createRng(1))).toThrow(RangeError);
    expect(() => pickN([1, 2], 1.5, createRng(1))).toThrow(RangeError);
  });
});
