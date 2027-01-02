import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PanoTrail } from '../lib/types';
import { ViewControls } from './ViewControls';

const NONE: PanoTrail = { canUndo: false, marked: false };

function setUp(trail: PanoTrail) {
  const actions = { onReturnToStart: vi.fn(), onStepBack: vi.fn(), onToggleMark: vi.fn() };
  const { rerender } = render(<ViewControls trail={trail} {...actions} />);
  const update = (next: PanoTrail) => rerender(<ViewControls trail={next} {...actions} />);
  return { ...actions, update };
}

it('names each button, its key and its tooltip', () => {
  setUp({ canUndo: true, marked: false });
  for (const [id, name, key] of [
    ['return-to-start', 'Back to start', 'R'],
    ['step-back', 'Step back', 'Z'],
    ['mark-spot', 'Mark this spot', 'C'],
  ]) {
    const button = screen.getByTestId(id);
    expect(button).toHaveAccessibleName(name);
    expect(button).toHaveAttribute('aria-keyshortcuts', key);
    expect(button).toHaveAttribute('title', `${name} (${key})`);
  }
});

it('presses', () => {
  const { onReturnToStart, onStepBack, onToggleMark } = setUp({ canUndo: true, marked: false });
  for (const id of ['return-to-start', 'step-back', 'mark-spot']) {
    fireEvent.click(screen.getByTestId(id));
  }
  expect(onReturnToStart).toHaveBeenCalledTimes(1);
  expect(onStepBack).toHaveBeenCalledTimes(1);
  expect(onToggleMark).toHaveBeenCalledTimes(1);
});

it('has nothing to step back to before the first move, and keeps the focus when it runs out', () => {
  const { onStepBack, update } = setUp({ canUndo: true, marked: false });
  const button = screen.getByTestId('step-back');
  button.focus();
  update(NONE);

  expect(button).toHaveAttribute('aria-disabled', 'true');
  // Were the focus lost, the next Enter would make the guess.
  expect(button).toHaveFocus();
  fireEvent.click(button);
  expect(onStepBack).not.toHaveBeenCalled();
});

it('offers the way back to a mark, and says what has happened', () => {
  const { update } = setUp(NONE);
  const mark = screen.getByTestId('mark-spot');

  update({ canUndo: false, marked: true });
  expect(mark).toHaveAccessibleName('Back to your mark');
  expect(mark).toHaveAttribute('title', 'Back to your mark (C)');
  expect(screen.getByText('Spot marked.')).toHaveAttribute('aria-live', 'polite');

  update({ canUndo: true, marked: false });
  expect(mark).toHaveAccessibleName('Mark this spot');
  expect(screen.getByText('Back at your mark.')).toHaveAttribute('aria-live', 'polite');
});

it('says nothing of a mark that went with its street', () => {
  const { update } = setUp(NONE);
  update({ canUndo: true, marked: true });
  update(NONE);
  expect(screen.queryByText('Back at your mark.')).not.toBeInTheDocument();
  expect(screen.queryByText('Spot marked.')).not.toBeInTheDocument();
});

it('leaves out what the player cannot do', () => {
  const { container } = render(<ViewControls trail={NONE} />);
  expect(container).toBeEmptyDOMElement();
});
