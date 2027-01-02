import type { ReactNode, Ref } from 'react';
import { Compass } from '../../game/Compass';
import { Posts, Sign } from '../../game/Sign';
import { ViewControls } from '../../game/ViewControls';
import type { MatchState } from '../../lib/partyTypes';
import type { PanoTrail } from '../../lib/types';
import { cx } from '../../ui';
import { LeaveParty } from './LeaveParty';
import { isHurried, leavingOf, roundText } from './matchText';
import { useSecondsLeft } from './useSecondsLeft';

const URGENT_S = 10;

type MatchClockProps = {
  deadline: string;
  offsetMs: number;
  /** A guess has cut the round short. */
  hurried: boolean;
};

function MatchClock({ deadline, offsetMs, hurried }: MatchClockProps) {
  const seconds = useSecondsLeft(deadline, offsetMs);
  const urgent = seconds <= URGENT_S;
  const minutes = Math.floor(seconds / 60);

  return (
    <div className="grid min-w-15 place-items-center px-2 sm:px-3">
      <div
        role="timer"
        aria-label="Time left"
        data-testid="match-clock"
        // In the last ten seconds the numbers go on a plate of their own, in a larger size.
        className={cx(
          'tabular-nums',
          urgent
            ? 'min-w-12 rounded-md border-4 px-1 pt-0.5 text-center text-2xl leading-none font-[850]'
            : 'font-extrabold',
          urgent && !hurried && 'border-accent bg-sand-50 text-harbour-950',
          hurried && 'bg-accent text-on-accent',
          hurried && (urgent ? 'border-sand-50' : 'rounded-md px-1.5 pt-0.5'),
        )}
      >
        {urgent ? seconds : `${minutes}:${String(seconds % 60).padStart(2, '0')}`}
      </div>
      <p aria-live="polite" className="sr-only">
        {urgent && 'Ten seconds left'}
      </p>
    </div>
  );
}

type MatchHudProps = {
  match: MatchState;
  /** From this device's clock to the server's. */
  offsetMs: number;
  /** Where the player is facing. */
  heading: number;
  trail: PanoTrail;
  /** The round number, which takes the focus as a round begins. */
  roundRef: Ref<HTMLHeadingElement>;
  /** Left out when the player cannot do it. */
  onFaceNorth?: () => void;
  onReturnToStart?: () => void;
  onStepBack?: () => void;
  onToggleMark?: () => void;
  onLeave: () => Promise<void>;
  /** What hangs under the sign: the mode's own status and the players. */
  children: ReactNode;
};

/**
 * The round, the clock and the view, on a sign over the road as in a solo game. On a low screen the
 * two signs share a row.
 */
export function MatchHud(props: MatchHudProps) {
  const { match, offsetMs, heading, trail, roundRef, children } = props;
  const { onFaceNorth, onReturnToStart, onStepBack, onToggleMark, onLeave } = props;
  const { deadline } = match;

  return (
    <div className="pointer-events-none absolute inset-x-2 top-0 flex flex-col items-center gap-1.5 text-sm min-[24rem]:text-[0.9375rem] sm:text-base">
      <div className="flex flex-col items-center gap-1.5 *:pointer-events-auto [@media(max-height:32rem)]:flex-row [@media(max-height:32rem)]:items-end [@media(max-height:32rem)]:gap-3">
        <div>
          <Posts className="h-2.5 w-3/5" />
          <Sign className="flex items-stretch divide-x-2 divide-sand-50 whitespace-nowrap">
            <h2
              ref={roundRef}
              tabIndex={-1}
              data-testid="match-round"
              className="grid place-items-center px-2 text-[length:inherit] font-extrabold tracking-normal shadow-none outline-none sm:px-4"
            >
              {roundText(match)}
            </h2>
            {deadline && (
              <MatchClock
                key={deadline}
                deadline={deadline}
                offsetMs={offsetMs}
                hurried={isHurried(match)}
              />
            )}
            <Compass heading={heading} onFaceNorth={onFaceNorth} />
          </Sign>
        </div>
        <LeaveParty onLeave={onLeave} {...leavingOf(match)}>
          <ViewControls
            trail={trail}
            onReturnToStart={onReturnToStart}
            onStepBack={onStepBack}
            onToggleMark={onToggleMark}
          />
        </LeaveParty>
      </div>
      {/* On a wide screen this stays to the left of the map, as large as that grows, and lets a drag
          through to the street. On a phone the players may have to be scrolled. */}
      <div className="flex w-full flex-col items-center gap-1.5 max-md:*:pointer-events-auto md:w-[calc(44vw-2.5rem)] md:items-start md:self-start md:pl-2">
        {children}
      </div>
    </div>
  );
}
