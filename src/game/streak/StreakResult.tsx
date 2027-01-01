import type { ReactNode, Ref } from 'react';
import { Link } from 'react-router';
import type { StreakResult as Result } from '../../lib/onlineTypes';
import { Button } from '../../ui';
import { Roadside } from '../Roadside';
import { Sign } from '../Sign';
import { pinText, verdictText } from './streakText';

type StreakVerdictProps = {
  result: Result;
  /** What comes next: another street or the ending. */
  children: ReactNode;
};

/** Whether the pin was in the right suburb, in words. The map beside it shows the same. */
export function StreakVerdict({ result, children }: StreakVerdictProps) {
  const pin = pinText(result);

  return (
    <Roadside
      data-testid="streak-result"
      aria-label="Your answer"
      heading={
        <h2 className="text-xl md:text-2xl">
          {result.finished ? 'Streak over' : `Streak ${result.streak}`}
        </h2>
      }
      sign={
        <Sign className="px-4 py-4 md:px-5 md:py-5">
          <p className="text-3xl leading-tight font-[850] tracking-tight wrap-break-word md:text-4xl">
            {verdictText(result)}
          </p>{' '}
          {pin && <p className="mt-1 text-lg leading-snug font-bold">{pin}</p>}
        </Sign>
      }
    >
      {children}
    </Roadside>
  );
}

type StreakResultProps = {
  result: Result;
  nextRef: Ref<HTMLButtonElement>;
  onNext: () => void;
};

/** A right answer, and the way on to the next street. */
export function StreakResult({ result, nextRef, onNext }: StreakResultProps) {
  return (
    <StreakVerdict result={result}>
      {/* On a phone these come up where the guess button was. The second click of a double click
          on that one must neither skip the result nor leave the game. */}
      <div className="flex items-center gap-6">
        <Button
          ref={nextRef}
          size="lg"
          data-testid="streak-next"
          className="flex-1"
          onClick={(event) => {
            if (event.detail <= 1) onNext();
          }}
        >
          Next street
        </Button>
        <Link
          to="/streak"
          className="py-3 font-bold"
          onClick={(event) => {
            if (event.detail > 1) event.preventDefault();
          }}
        >
          Leave game
        </Link>
      </div>
    </StreakVerdict>
  );
}
