import { describe, expect, test } from 'vitest';
import { batchesOf, pendingCandidates } from './poolQueue';

describe('pendingCandidates', () => {
  test('pendingCandidates skips checked ids and keeps file order', () => {
    const points: [number, number][] = [
      [-36.81, 174.71],
      [-36.82, 174.72],
      [-36.83, 174.73],
      [-36.84, 174.74],
    ];

    expect(pendingCandidates(points, [3, 1])).toEqual([
      { extId: 2, lat: -36.82, lng: 174.72 },
      { extId: 4, lat: -36.84, lng: 174.74 },
    ]);
    expect(pendingCandidates(points, []).map(({ extId }) => extId)).toEqual([1, 2, 3, 4]);
    expect(pendingCandidates(points, [1, 2, 3, 4])).toEqual([]);
  });
});

describe('batchesOf', () => {
  test('cuts a list into batches in order, the last one short', () => {
    expect(batchesOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batchesOf([], 2)).toEqual([]);
  });
});
