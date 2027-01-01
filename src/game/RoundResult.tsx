import type { CSSProperties, Ref } from 'react';
import { formatDistance, formatScore } from '../lib/format';
import type { GuessResult } from '../lib/types';
import { Button } from '../ui';
import { Roadside } from './Roadside';
import { Sign } from './Sign';
import { bearingFromPin, formatPoints, placeText } from './text';

type RoundResultProps = {
  result: GuessResult;
  totalRounds: number;
  /** The clock ran out before the player guessed. */
  timedOut: boolean;
  nextRef: Ref<HTMLButtonElement>;
  onNext: () => void;
};

/** The sign's arrow. It swings round from north to point from the pin to the place. */
function Arrow({ bearing }: { bearing: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      style={{ '--bearing': `${bearing}deg` } as CSSProperties}
      className="size-16 shrink-0 rotate-(--bearing) fill-sand-50 transition-[rotate] delay-150 duration-700 ease-settle md:size-20 starting:rotate-0"
    >
      <path d="M24 3l18 19h-11.5v23h-13V22H6z" />
    </svg>
  );
}

/** How the round went, in words. The map beside it shows the same. */
export function RoundResult({ result, totalRounds, timedOut, nextRef, onNext }: RoundResultProps) {
  const { distanceM } = result;
  const bearing = bearingFromPin(result);

  return (
    <Roadside
      data-testid="round-result"
      aria-label="Round result"
      heading={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl md:text-2xl">
            Round {result.roundNo} of {totalRounds}
          </h2>
          {timedOut && (
            <p className="rounded-control border-4 border-accent bg-sand-50 px-3 pt-1 pb-0.5 text-lg leading-tight font-extrabold text-harbour-950">
              Time's up
            </p>
          )}
        </div>
      }
      sign={
        <Sign className="flex items-center justify-between gap-4 px-4 py-3 md:px-5 md:py-4">
          <div>
            <p
              data-testid="result-distance"
              className="text-5xl leading-none font-[850] tracking-tight md:text-6xl"
            >
              {distanceM === null ? 'No guess' : formatDistance(distanceM)}
            </p>
            <p className="mt-1 text-lg leading-snug font-bold">
              {distanceM === null ? 'The clock beat you to it' : placeText(result)}
            </p>
          </div>
          {bearing !== null && <Arrow bearing={bearing} />}
        </Sign>
      }
    >
      <p
        data-testid="result-score"
        className="text-3xl leading-tight font-extrabold tabular-nums md:text-4xl"
      >
        {formatPoints(result.score)}
      </p>
      <p className="mt-1 text-ink-muted">Total so far: {formatScore(result.totalScore)}</p>
      <Button
        ref={nextRef}
        size="lg"
        data-testid="next-button"
        className="mt-4 w-full"
        onClick={(event) => {
          // On a phone this button comes up where the guess button was. The second click of a
          // double click on that one must not skip the result.
          if (event.detail <= 1) onNext();
        }}
      >
        {result.finished ? 'See final score' : 'Next round'}
      </Button>
    </Roadside>
  );
}
