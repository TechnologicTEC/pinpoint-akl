import type { Ref } from 'react';
import type { RoundInfo } from '../lib/types';
import { Compass } from './Compass';
import { Countdown } from './Countdown';
import { Posts, Sign } from './Sign';
import { formatPoints } from './text';

type HudProps = {
  round: RoundInfo;
  heading: number;
  /** The round number, which takes the focus as a round begins. */
  roundRef: Ref<HTMLHeadingElement>;
  /** Left out when the player cannot do it. */
  onFaceNorth?: () => void;
  onReturnToStart?: () => void;
};

/**
 * Everything about the round and the view, on a sign hung over the road: the top of a street
 * view is mostly sky, so it hides the least there.
 */
export function Hud({ round, heading, roundRef, onFaceNorth, onReturnToStart }: HudProps) {
  return (
    <div className="pointer-events-none absolute inset-x-2 top-0 flex flex-col items-center text-sm min-[24rem]:text-[0.9375rem] sm:text-base [@media(max-height:32rem)]:flex-row [@media(max-height:32rem)]:items-start [@media(max-height:32rem)]:justify-center [@media(max-height:32rem)]:gap-3">
      <div className="pointer-events-auto">
        <Posts className="h-2.5 w-3/5" />
        <Sign className="flex items-stretch divide-x-2 divide-sand-50 whitespace-nowrap">
          <h2
            ref={roundRef}
            tabIndex={-1}
            data-testid="hud-round"
            className="grid place-items-center px-2 text-[length:inherit] font-extrabold tracking-normal shadow-none outline-none sm:px-4"
          >
            Round {round.roundNo} of {round.totalRounds}
          </h2>
          <p
            data-testid="hud-score"
            className="grid place-items-center px-2 font-extrabold tabular-nums sm:px-4"
          >
            {formatPoints(round.totalScore)}
          </p>
          {round.deadline && <Countdown key={round.deadline} deadline={round.deadline} />}
          <Compass heading={heading} onFaceNorth={onFaceNorth} />
        </Sign>
      </div>
      {onReturnToStart && (
        <div className="pointer-events-auto">
          <Posts className="h-2.5 w-3/5" />
          <Sign>
            <button
              type="button"
              data-testid="return-to-start"
              aria-keyshortcuts="R"
              title="Back to start (R)"
              onClick={onReturnToStart}
              className="min-h-11 rounded-sm px-4 font-extrabold transition-colors duration-150 hover:bg-sand-50/15 active:bg-sand-50/25"
            >
              Back to start
            </button>
          </Sign>
        </div>
      )}
    </div>
  );
}
