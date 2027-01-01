import { describe, expect, it } from 'vitest';
import { clockOffset, secondsLeft } from './clock';

const SERVER_NOW = '2027-01-01T08:00:00+00:00';
const DEADLINE = '2027-01-01T08:00:30+00:00';

describe('the clock of a match', () => {
  it.each([
    ['40 s fast', '2027-01-01T08:00:40Z'],
    ['right', '2027-01-01T08:00:00Z'],
    ['40 s slow', '2027-01-01T07:59:20Z'],
  ])('a device clock that is %s gives 30 for a deadline 30 s ahead', (_, deviceNow) => {
    const now = Date.parse(deviceNow);
    const offset = clockOffset(SERVER_NOW, now);

    expect(secondsLeft(DEADLINE, offset, now)).toBe(30);
    expect(secondsLeft(DEADLINE, offset, now + 10_000)).toBe(20);
  });

  it('the offset is what to add to the device clock', () => {
    expect(clockOffset(SERVER_NOW, Date.parse('2027-01-01T08:00:40Z'))).toBe(-40_000);
  });

  it('a second that has begun counts, and there are never fewer than none', () => {
    const deadline = Date.parse(DEADLINE);

    expect(secondsLeft(DEADLINE, 0, deadline - 1)).toBe(1);
    expect(secondsLeft(DEADLINE, 0, deadline)).toBe(0);
    expect(secondsLeft(DEADLINE, 0, deadline + 5_000)).toBe(0);
  });
});
