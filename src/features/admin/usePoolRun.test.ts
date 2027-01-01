import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CheckedRow, OnlineApi, PoolStatus } from '../../lib/onlineTypes';
import { GameError, PanoError, type LatLng } from '../../lib/types';
import { deferred, fakeOnline } from '../../test/helpers';
import { usePoolRun } from './usePoolRun';

type Verify = (point: LatLng) => Promise<string | null>;

/** Points in the city centre, which is also on the All Auckland and Central Isthmus maps. */
const pointsOf = (count: number): [number, number][] =>
  Array.from({ length: count }, (_, index) => [-36.86 + index * 0.0001, 174.76]);

const statusOf = (overrides: Partial<PoolStatus> = {}): PoolStatus => ({
  suburbs: 284,
  checked: [],
  verifiedByMap: {},
  stale: [],
  ...overrides,
});

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

const idAt = ({ lat }: LatLng) => `pano-${lat}`;

function poolApi(overrides: Partial<OnlineApi> = {}) {
  const adminStatus = vi.fn<OnlineApi['adminStatus']>().mockResolvedValue(statusOf());
  const adminSaveChecked = vi.fn<OnlineApi['adminSaveChecked']>(async (rows) => rows.length);
  const adminRecheck = vi.fn<OnlineApi['adminRecheck']>(async (rows) => rows.length);
  const api = fakeOnline({ adminStatus, adminSaveChecked, adminRecheck, ...overrides });
  return { api, adminStatus, adminSaveChecked, adminRecheck };
}

/** The hook with the pool loaded from a candidate file of `count` points. */
async function renderPool(api: OnlineApi, count: number, verify: Verify) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ release: 'test', points: pointsOf(count) })),
  );
  const hook = renderHook(() => usePoolRun(api, async () => verify));
  await waitFor(() => expect(hook.result.current.pool).not.toBeNull());
  return hook;
}

const savedIds = (save: { mock: { calls: [CheckedRow[]][] } }) =>
  save.mock.calls.map(([rows]) => rows.map(({ extId }) => extId));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('usePoolRun', () => {
  test('a run checks pending candidates four at a time and saves in batches of 50 with ids and nulls', async () => {
    const { api, adminStatus, adminSaveChecked } = poolApi();
    adminStatus.mockResolvedValue(statusOf({ checked: [1, 2] }));
    const points = pointsOf(122);
    let inFlight = 0;
    let most = 0;
    const verify = vi.fn<Verify>(async (point) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return point.lat === points[4][0] ? null : idAt(point);
    });
    const { result } = await renderPool(api, 122, verify);

    await act(() => result.current.start());

    expect(most).toBe(4);
    expect(savedIds(adminSaveChecked)).toEqual([range(3, 52), range(53, 102), range(103, 122)]);
    const rows = adminSaveChecked.mock.calls[0][0];
    expect(rows[0]).toEqual({
      extId: 3,
      lat: points[2][0],
      lng: 174.76,
      panoId: `pano-${points[2][0]}`,
    });
    expect(rows[2]).toEqual({ extId: 5, lat: points[4][0], lng: 174.76, panoId: null });
    expect(result.current).toMatchObject({ activity: 'idle', outcome: 'finished', problem: null });
  });

  test('never has a fifth lookup under way while four are unanswered', async () => {
    const { api } = poolApi();
    const answers = range(1, 6).map(() => deferred<string | null>());
    let asked = 0;
    const verify = vi.fn<Verify>(() => answers[asked++].promise);
    const { result } = await renderPool(api, 6, verify);

    let run!: Promise<void>;
    await act(async () => {
      run = result.current.start();
    });
    expect(verify).toHaveBeenCalledTimes(4);

    await act(async () => answers[1].resolve('b'));
    expect(verify).toHaveBeenCalledTimes(5);

    await act(async () => {
      answers.forEach((answer) => answer.resolve('x'));
      await run;
    });
    expect(verify).toHaveBeenCalledTimes(6);
  });

  test('Pause stops after the current lookups and saves what it has', async () => {
    const { api, adminSaveChecked } = poolApi();
    const answers = range(1, 20).map(() => deferred<string | null>());
    let asked = 0;
    const verify = vi.fn<Verify>(() => answers[asked++].promise);
    const { result } = await renderPool(api, 20, verify);

    let run!: Promise<void>;
    await act(async () => {
      run = result.current.start();
    });
    await act(async () => answers[0].resolve('a'));
    act(() => result.current.pause());
    expect(result.current.activity).toBe('pausing');
    expect(adminSaveChecked).not.toHaveBeenCalled();

    await act(async () => {
      answers.slice(1, 5).forEach((answer) => answer.resolve(null));
      await run;
    });

    expect(verify).toHaveBeenCalledTimes(5);
    expect(adminSaveChecked).toHaveBeenCalledTimes(1);
    expect(adminSaveChecked.mock.calls[0][0].map((row) => [row.extId, row.panoId])).toEqual([
      [1, 'a'],
      [2, null],
      [3, null],
      [4, null],
      [5, null],
    ]);
    expect(result.current).toMatchObject({ activity: 'idle', outcome: 'paused' });
    expect(result.current.pool?.status.checked).toEqual([1, 2, 3, 4, 5]);
  });

  test('leaving the page pauses the run', async () => {
    const { api, adminSaveChecked } = poolApi();
    const answers = range(1, 20).map(() => deferred<string | null>());
    let asked = 0;
    const verify = vi.fn<Verify>(() => answers[asked++].promise);
    const { result, unmount } = await renderPool(api, 20, verify);
    let run!: Promise<void>;
    await act(async () => {
      run = result.current.start();
    });

    unmount();
    answers.forEach((answer) => answer.resolve('x'));
    await run;

    expect(savedIds(adminSaveChecked)).toEqual([[1, 2, 3, 4]]);
  });

  test('provider_down stops the run and saves nothing unverified as rejected', async () => {
    const { api, adminSaveChecked } = poolApi();
    const points = pointsOf(120);
    const verify = vi.fn<Verify>(async (point) => {
      if (point.lat === points[59][0]) throw new PanoError('provider_down');
      return idAt(point);
    });
    const { result } = await renderPool(api, 120, verify);

    await act(() => result.current.start());

    expect(result.current).toMatchObject({
      activity: 'idle',
      outcome: null,
      problem: 'Street View isn’t answering. Try again later.',
    });
    expect(savedIds(adminSaveChecked)).toEqual([range(1, 50)]);
    expect(adminSaveChecked.mock.calls[0][0].every((row) => row.panoId !== null)).toBe(true);
    // The three other lookups under way finish, and no more are started.
    expect(verify.mock.calls.length).toBeLessThanOrEqual(63);
  });

  test('a verifier that cannot be made stops the run', async () => {
    const { api } = poolApi();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ points: pointsOf(3) })),
    );
    const { result } = renderHook(() =>
      usePoolRun(api, () => Promise.reject(new PanoError('provider_down'))),
    );
    await waitFor(() => expect(result.current.pool).not.toBeNull());

    await act(() => result.current.start());

    expect(result.current.problem).toBe('Street View isn’t answering. Try again later.');
    expect(result.current.activity).toBe('idle');
  });

  test('a failed save stops the run and a restart re-reads adminStatus', async () => {
    const { api, adminStatus, adminSaveChecked } = poolApi();
    adminSaveChecked
      .mockResolvedValueOnce(50)
      .mockRejectedValueOnce(new GameError('server_unavailable'));
    const { result } = await renderPool(api, 120, async (point) => idAt(point));

    await act(() => result.current.start());

    expect(result.current.activity).toBe('idle');
    expect(result.current.problem).toMatch(/game server isn’t answering/);
    expect(result.current.pool?.status.checked).toEqual(range(1, 50));
    expect(adminSaveChecked).toHaveBeenCalledTimes(2);

    // The save had reached the server after all: only its answer was lost.
    adminStatus.mockClear().mockResolvedValue(statusOf({ checked: range(1, 100) }));
    adminSaveChecked.mockClear();
    await act(() => result.current.start());

    expect(adminStatus).toHaveBeenCalledTimes(1);
    expect(savedIds(adminSaveChecked)).toEqual([range(101, 120)]);
    expect(result.current).toMatchObject({ problem: null, outcome: 'finished' });
  });

  test('stale locations are re-checked first', async () => {
    const { api, adminStatus, adminSaveChecked, adminRecheck } = poolApi();
    adminStatus.mockResolvedValue(
      statusOf({
        checked: [1],
        verifiedByMap: { auckland: 10, 'north-shore': 5 },
        stale: [
          { id: 901, lat: -36.8, lng: 174.75 },
          { id: 902, lat: -36.79, lng: 174.75 },
        ],
      }),
    );
    const verify = vi.fn<Verify>(async (point) => (point.lat === -36.79 ? null : idAt(point)));
    const { result } = await renderPool(api, 2, verify);

    await act(() => result.current.start());

    expect(adminRecheck.mock.calls).toEqual([
      [
        [
          { id: 901, panoId: 'pano--36.8' },
          { id: 902, panoId: null },
        ],
      ],
    ]);
    expect(savedIds(adminSaveChecked)).toEqual([[2]]);
    expect(adminRecheck.mock.invocationCallOrder[0]).toBeLessThan(
      adminSaveChecked.mock.invocationCallOrder[0],
    );
    expect(result.current.pool?.status).toMatchObject({
      stale: [],
      checked: [1, 2],
      verifiedByMap: { auckland: 12, 'north-shore': 6 },
    });
  });

  test('a second start while one is under way does nothing', async () => {
    const { api, adminStatus } = poolApi();
    const { result } = await renderPool(api, 2, async () => 'x');
    adminStatus.mockClear();

    await act(async () => {
      await Promise.all([result.current.start(), result.current.start()]);
    });

    expect(adminStatus).toHaveBeenCalledTimes(1);
  });
});
