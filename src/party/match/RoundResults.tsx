import { useRef, type ReactNode, type Ref } from 'react';
import { Roadside } from '../../game/Roadside';
import { Sign } from '../../game/Sign';
import { formatPoints } from '../../game/text';
import { formatDistance, formatScore } from '../../lib/format';
import type { MatchState } from '../../lib/partyTypes';
import { Alert } from '../../ui';
import { LeaveParty } from './LeaveParty';
import { findPlayer, leavingOf, ranked, roundText } from './matchText';
import { PlayerBadge } from './Scoreboard';
import { useSecondsLeft } from './useSecondsLeft';

type NextUpProps = { endsAt: string; offsetMs: number; last: boolean };

function NextUp({ endsAt, offsetMs, last }: NextUpProps) {
  const seconds = useSecondsLeft(endsAt, offsetMs);
  return (
    <p className="text-xl font-bold tabular-nums">
      {last ? 'Final standings' : 'Next round'} in {seconds}
    </p>
  );
}

type RoundResultsProps = {
  match: MatchState;
  me: string;
  /** From this device's clock to the server's. */
  offsetMs: number;
  headingRef: Ref<HTMLHeadingElement>;
  /** What the mode has to say about the round. */
  note?: ReactNode;
  /** What has gone wrong meanwhile. */
  error: string | null;
  onLeave: () => Promise<void>;
};

/**
 * How everyone did in the round, best first. The map beside it shows the same. It is up for 8 s, so
 * it starts with the player's own row in sight, wherever in the list that is.
 */
export function RoundResults(props: RoundResultsProps) {
  const { match, me, offsetMs, headingRef, note, error, onLeave } = props;
  const { result, phaseEndsAt, status } = match;
  const mineRef = useRef<HTMLLIElement>(null);

  return (
    <Roadside
      data-testid="match-results"
      aria-label="Round results"
      startAt={mineRef}
      heading={
        <>
          <h2 ref={headingRef} tabIndex={-1} className="text-xl shadow-none outline-none md:text-2xl">
            {roundText(match)}
          </h2>
          {note}
        </>
      }
      sign={
        <Sign className="px-3 py-1 md:px-4">
          <ol role="list" className="divide-y-2 divide-sand-50/25">
            {ranked(result?.guesses ?? []).map(({ playerId, distanceM, score }) => {
              const player = findPlayer(match, playerId);
              return (
                <li
                  key={playerId}
                  ref={playerId === me ? mineRef : undefined}
                  data-testid="match-result-row"
                  className="flex items-center gap-3 py-2 leading-tight tabular-nums"
                >
                  <PlayerBadge match={match} playerId={playerId} />
                  <div className="min-w-0 flex-1">
                    <p className="text-lg leading-tight font-extrabold break-words">
                      {player?.nickname} {playerId === me && <span className="font-bold">(you)</span>}
                    </p>
                    <p>Total {formatScore(player?.totalScore ?? 0)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-lg font-extrabold">{formatPoints(score)}</p>
                    <p>{distanceM === null ? 'No guess' : formatDistance(distanceM)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Sign>
      }
    >
      {error && <Alert className="mb-3">{error}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {phaseEndsAt && (
          <NextUp
            key={phaseEndsAt}
            endsAt={phaseEndsAt}
            offsetMs={offsetMs}
            // A match is settled as its last round resolves.
            last={status !== 'active'}
          />
        )}
        <LeaveParty onLeave={onLeave} {...leavingOf(match)} />
      </div>
    </Roadside>
  );
}
