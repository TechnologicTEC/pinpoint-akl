import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PanoTrail } from '../lib/types';
import { useTrail } from './useTrail';

const view = (heading: number, pitch = 0) => ({ heading, pitch, zoom: 1 });

/** A trail on the street's first panorama, and what it has said of itself so far. */
function startTrail() {
  const onChange = vi.fn<(trail: PanoTrail) => void>();
  const { result } = renderHook(() => useTrail(onChange));
  const trail = result.current;
  trail.begin('a');
  return { trail, said: () => onChange.mock.calls.map(([state]) => state) };
}

it('steps back through every move, last first, with the view each had', () => {
  const { trail, said } = startTrail();
  trail.walkedTo('b', view(10, 5));
  trail.walkedTo('c', view(20));
  trail.goTo({ pano: 'a', ...view(90) }, view(30)); // back to the start

  expect(trail.stepBack()).toEqual({ pano: 'c', ...view(30) });
  expect(trail.stepBack()).toEqual({ pano: 'b', ...view(20) });
  expect(trail.stepBack()).toEqual({ pano: 'a', ...view(10, 5) });
  expect(trail.stepBack()).toBeNull();
  expect(said()).toEqual([
    { canUndo: true, marked: false },
    { canUndo: false, marked: false },
  ]);
});

it('a mark is returned to once and then lifted; returning is itself a step that can be undone', () => {
  const { trail, said } = startTrail();
  trail.walkedTo('b', view(10));
  expect(trail.toggleMark(view(45, -5))).toBeNull();
  trail.walkedTo('c', view(50));

  expect(trail.toggleMark(view(60))).toEqual({ pano: 'b', ...view(45, -5) });
  expect(said().at(-1)).toEqual({ canUndo: true, marked: false });
  expect(trail.stepBack()).toEqual({ pano: 'c', ...view(60) });

  expect(trail.toggleMark(view(60))).toBeNull(); // a new mark, at c
  expect(said().at(-1)).toEqual({ canUndo: true, marked: true });
});

it('lifting a mark from the spot itself is no step, so that there is nothing to take back', () => {
  const { trail, said } = startTrail();
  trail.toggleMark(view(45));

  expect(trail.toggleMark(view(45))).toEqual({ pano: 'a', ...view(45) });
  expect(said().at(-1)).toEqual({ canUndo: false, marked: false });
  expect(trail.stepBack()).toBeNull();
});

it('a mark outlives steps back', () => {
  const { trail } = startTrail();
  trail.walkedTo('b', view(10));
  trail.toggleMark(view(20));
  trail.stepBack();

  expect(trail.toggleMark(view(10))).toEqual({ pano: 'b', ...view(20) });
});

it('a new street empties the trail and the mark', () => {
  const { trail, said } = startTrail();
  trail.walkedTo('b', view(10));
  trail.toggleMark(view(20));

  trail.begin('z');

  expect(said().at(-1)).toEqual({ canUndo: false, marked: false });
  expect(trail.stepBack()).toBeNull();
  expect(trail.toggleMark(view(0))).toBeNull(); // marks, as there is nothing to go back to
});

it('does not take going where the player already is for a move', () => {
  const { trail, said } = startTrail();
  trail.walkedTo('a', view(10));
  trail.goTo({ pano: 'a', ...view(0) }, view(0));
  expect(said()).toEqual([]);

  trail.goTo({ pano: 'a', ...view(0) }, view(70)); // the same place, facing another way
  expect(trail.stepBack()).toEqual({ pano: 'a', ...view(70) });
});

it('knows of no place to step from or mark until the street is showing', () => {
  const { trail, said } = startTrail();
  trail.begin(null);
  trail.walkedTo('b', view(10));

  expect(trail.stepBack()).toBeNull();
  expect(trail.toggleMark(view(0))).toBeNull();
  expect(said()).toEqual([]);
});

it('keeps the last 200 steps', () => {
  const { trail } = startTrail();
  for (let step = 1; step <= 205; step += 1) trail.walkedTo(`p${step}`, view(step));

  let steps = 0;
  let last = null;
  for (let spot = trail.stepBack(); spot; spot = trail.stepBack()) {
    steps += 1;
    last = spot;
  }
  expect(steps).toBe(200);
  expect(last).toEqual({ pano: 'p5', ...view(6) });
});
