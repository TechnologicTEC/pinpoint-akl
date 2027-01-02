import { divisionAt, DIVISIONS } from '../../features/ranked/divisions';
import { DivisionBadge } from '../../features/ranked/DivisionBadge';
import { formatScore } from '../../lib/format';
import type { MatchState } from '../../lib/partyTypes';
import { rankingOf } from './matchText';

function changeText(change: number): string {
  if (change === 0) return ' (no change)';
  return ` (${change > 0 ? '+' : '−'}${formatScore(Math.abs(change))})`;
}

/** What a ranked match did to the player's rating. Nothing for a party's match. */
export function RankedResult({ match, me }: { match: MatchState; me: string }) {
  const mine = rankingOf(match, me);
  if (!mine) return null;
  const { rating, division, change } = mine;
  const rank = DIVISIONS.findIndex(({ slug }) => slug === division);
  const climbed = rank - DIVISIONS.indexOf(divisionAt(rating - (change ?? 0)));

  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p data-testid="ranked-change" className="text-xl font-bold tabular-nums">
          Rating {formatScore(rating)}
          {change !== null && changeText(change)}
        </p>
        <DivisionBadge division={division} />
      </div>
      {climbed !== 0 && (
        <p className="mt-1 font-bold">
          You’re {climbed > 0 ? 'up' : 'down'} to {DIVISIONS[rank].name}.
        </p>
      )}
    </div>
  );
}
