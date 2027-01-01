// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { formatDistance, formatScore } from './format';

describe('formatDistance', () => {
  it('shows whole metres below a kilometre', () => {
    expect(formatDistance(840.4)).toBe('840 m');
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(999.4)).toBe('999 m');
  });

  it('shows kilometres with one decimal from 999.5 m', () => {
    expect(formatDistance(999.5)).toBe('1.0 km');
    expect(formatDistance(3178.9)).toBe('3.2 km');
    expect(formatDistance(99949)).toBe('99.9 km');
  });

  it('shows whole kilometres from 99.95 km', () => {
    expect(formatDistance(99950)).toBe('100 km');
    expect(formatDistance(120400)).toBe('120 km');
  });
});

describe('formatScore', () => {
  it('groups thousands with a comma', () => {
    expect(formatScore(4493)).toBe('4,493');
    expect(formatScore(25000)).toBe('25,000');
    expect(formatScore(1234567)).toBe('1,234,567');
  });

  it('leaves small scores alone', () => {
    expect(formatScore(0)).toBe('0');
    expect(formatScore(664)).toBe('664');
  });
});
