import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { StreakResult as Result } from '../../lib/onlineTypes';
import { StreakResult, StreakVerdict } from './StreakResult';

const right: Result = {
  roundNo: 3,
  correct: true,
  actual: { lat: -36.79, lng: 174.77 },
  guess: { lat: -36.79, lng: 174.78 },
  actualSuburb: { id: 'takapuna', name: 'Takapuna', paths: [] },
  guessSuburb: { id: 'takapuna', name: 'Takapuna' },
  streak: 3,
  finished: false,
  bestStreak: 5,
};
const wrong: Result = {
  ...right,
  correct: false,
  actualSuburb: { id: 'otahuhu', name: 'Ōtāhuhu', paths: [] },
  guessSuburb: { id: 'mangere', name: 'Māngere' },
  streak: 2,
  finished: true,
};

describe('StreakVerdict', () => {
  const verdict = (result: Result) => {
    render(<StreakVerdict result={result}>what comes next</StreakVerdict>);
    return screen.getByTestId('streak-result');
  };

  it('says yes to the right suburb', () => {
    const panel = verdict(right);
    expect(panel).toHaveTextContent('Yes, Takapuna.');
    expect(panel).not.toHaveTextContent('Your pin');
  });

  it('names the right suburb and the one that was pinned', () => {
    expect(verdict(wrong)).toHaveTextContent('No. That was Ōtāhuhu. Your pin is in Māngere.');
  });

  it('says so when the pin is in no suburb', () => {
    expect(verdict({ ...wrong, guessSuburb: null })).toHaveTextContent(
      'No. That was Ōtāhuhu. Your pin isn’t in any suburb.',
    );
  });
});

describe('StreakResult', () => {
  function renderResult() {
    const onNext = vi.fn();
    render(
      <MemoryRouter>
        <StreakResult result={right} nextRef={createRef()} onNext={onNext} />
      </MemoryRouter>,
    );
    return onNext;
  }

  it('shows the streak and offers the next street', () => {
    const onNext = renderResult();

    expect(screen.getByRole('heading', { level: 2, name: 'Streak 3' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next street' }));

    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('ignores the second click of a double click on the guess button', () => {
    const onNext = renderResult();

    fireEvent.click(screen.getByRole('button', { name: 'Next street' }), { detail: 2 });

    expect(onNext).not.toHaveBeenCalled();
  });

  it('can be left for the streak page', () => {
    renderResult();
    expect(screen.getByRole('link', { name: 'Leave game' })).toHaveAttribute('href', '/streak');
  });
});
