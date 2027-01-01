import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { RoundInfo } from '../lib/types';
import { useStreetView } from './useStreetView';

const round: RoundInfo = {
  roundNo: 1,
  totalRounds: 5,
  target: { panoId: 'a' },
  heading: 90,
  startedAt: '2027-01-01T00:00:00.000Z',
  deadline: null,
  totalScore: 0,
};
const callbacks = { onReady: () => {}, onError: () => {} };

it('follows the heading as the player turns, and starts each round on its own', () => {
  const { result, rerender } = renderHook(
    (current: RoundInfo | null) => useStreetView(current, callbacks),
    { initialProps: round },
  );
  expect(result.current.heading).toBe(90);

  act(() => result.current.onHeadingChange(181.4));
  expect(result.current.heading).toBe(181);
  act(() => result.current.onHeadingChange(359.8));
  expect(result.current.heading).toBe(0);

  rerender({ ...round, roundNo: 2, target: { panoId: 'b' }, heading: 45 });
  expect(result.current.heading).toBe(45);
});

it('stays on the last round between rounds', () => {
  const { result, rerender } = renderHook(
    (current: RoundInfo | null) => useStreetView(current, callbacks),
    { initialProps: round as RoundInfo | null },
  );
  rerender(null);
  expect(result.current.round).toBe(round);
});
