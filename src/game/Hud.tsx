import { useEffect, useEffectEvent, useId, useRef, useState, type Ref } from 'react';
import type { RoundInfo } from '../lib/types';
import { Compass } from './Compass';
import { Countdown } from './Countdown';
import { Posts, Sign } from './Sign';
import { formatPoints } from './text';

type HudProps = {
  round: RoundInfo;
  heading: number;
  /** In Suburb Streak, how many right answers in a row: shown instead of the round and the score. */
  streak?: number;
  /** The game is not on the server, though there is one. */
  browserOnly: boolean;
  /** The round number or the streak, which takes the focus as a round begins. */
  roundRef: Ref<HTMLHeadingElement>;
  /** Left out when the player cannot do it. */
  onFaceNorth?: () => void;
  onReturnToStart?: () => void;
  onLeave: () => void;
};

const PLATE = 'flex items-stretch divide-x-2 divide-sand-50';
const PLATE_BUTTON =
  'min-h-11 px-3 font-extrabold whitespace-nowrap transition-colors duration-150 ' +
  'first:rounded-l-sm last:rounded-r-sm hover:bg-sand-50/15 active:bg-sand-50/25 sm:px-4';

type LeaveQuestionProps = {
  onLeave: () => void;
  /** `hadFocus` says whether the focus was on the question, and so needs somewhere to go. */
  onStay: (hadFocus: boolean) => void;
};

function LeaveQuestion({ onLeave, onStay }: LeaveQuestionProps) {
  const questionId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const stay = () => onStay(groupRef.current?.contains(document.activeElement) ?? false);

  // Escape works wherever the focus is: it may have gone back to the map.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') stay();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-labelledby={questionId}
      className={PLATE}
      onKeyDown={(event) => {
        // The Enter that asked may still be down. It must not answer as well.
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
    >
      <p id={questionId} className="grid place-items-center px-3 text-center leading-tight sm:px-4">
        Leave this game?
      </p>
      <button
        type="button"
        data-testid="leave-confirm"
        onClick={(event) => {
          // This comes up where "Leave game" was. A double click there must only ask.
          if (event.detail <= 1) onLeave();
        }}
        className={PLATE_BUTTON}
      >
        Leave
      </button>
      <button
        type="button"
        data-testid="leave-cancel"
        autoFocus
        onClick={stay}
        className={PLATE_BUTTON}
      >
        Keep playing
      </button>
    </div>
  );
}

/**
 * Everything about the round and the view, on a sign hung over the road: the top of a street
 * view is mostly sky, so it hides the least there.
 */
export function Hud(props: HudProps) {
  const { round, heading, streak, browserOnly, roundRef } = props;
  const { onFaceNorth, onReturnToStart, onLeave } = props;
  const [asking, setAsking] = useState(false);
  const [refocusLeave, setRefocusLeave] = useState(false);

  return (
    <div className="pointer-events-none absolute inset-x-2 top-0 flex flex-col items-center text-sm min-[24rem]:text-[0.9375rem] sm:text-base [@media(max-height:32rem)]:flex-row [@media(max-height:32rem)]:items-start [@media(max-height:32rem)]:justify-center [@media(max-height:32rem)]:gap-3">
      <div className="pointer-events-auto">
        <Posts className="h-2.5 w-3/5" />
        <Sign className="flex items-stretch divide-x-2 divide-sand-50 whitespace-nowrap">
          <h2
            ref={roundRef}
            tabIndex={-1}
            data-testid={streak === undefined ? 'hud-round' : 'hud-streak'}
            className="grid place-items-center px-2 text-[length:inherit] font-extrabold tracking-normal shadow-none outline-none sm:px-4"
          >
            {streak === undefined
              ? `Round ${round.roundNo} of ${round.totalRounds}`
              : `Streak ${streak}`}
          </h2>
          {streak === undefined && (
            <p
              data-testid="hud-score"
              className="grid place-items-center px-2 font-extrabold tabular-nums sm:px-4"
            >
              {formatPoints(round.totalScore)}
            </p>
          )}
          {round.deadline && <Countdown key={round.deadline} deadline={round.deadline} />}
          <Compass heading={heading} onFaceNorth={onFaceNorth} />
        </Sign>
      </div>
      <div className="pointer-events-auto">
        <Posts className="h-2.5 w-3/5" />
        <Sign>
          {asking ? (
            <LeaveQuestion
              onLeave={onLeave}
              onStay={(hadFocus) => {
                setRefocusLeave(hadFocus);
                setAsking(false);
              }}
            />
          ) : (
            <div className={PLATE}>
              {onReturnToStart && (
                <button
                  type="button"
                  data-testid="return-to-start"
                  aria-keyshortcuts="R"
                  title="Back to start (R)"
                  onClick={onReturnToStart}
                  className={PLATE_BUTTON}
                >
                  Back to start
                </button>
              )}
              <button
                type="button"
                data-testid="leave-game"
                autoFocus={refocusLeave}
                onClick={() => setAsking(true)}
                className={PLATE_BUTTON}
              >
                Leave game
              </button>
            </div>
          )}
        </Sign>
        {browserOnly && (
          <p
            data-testid="hud-local"
            className="mx-auto mt-1.5 w-fit rounded-control bg-tide-700 px-3 py-0.5 text-sm font-bold text-sand-50"
          >
            Saved in this browser only
          </p>
        )}
      </div>
    </div>
  );
}
