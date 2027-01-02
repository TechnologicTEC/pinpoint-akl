import { DivisionBadge } from '../../features/ranked/DivisionBadge';
import { formatScore } from '../../lib/format';
import type { MatchState } from '../../lib/partyTypes';
import { divisionNews, rankingOf } from './matchText';

function changeText(change: number): string {
  if (change === 0) return ' (no change)';
  return ` (${change > 0 ? '+' : '−'}${formatScore(Math.abs(change))})`;
}

/** What a ranked match did to the player's rating. Nothing for a party's match. */
export function RankedResult({ match, me }: { match: MatchState; me: string }) {
  const mine = rankingOf(match, me);
  if (!mine) return null;
  const { rating, division, change } = mine;
  const news = divisionNews(mine);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p data-testid="ranked-change" className="font-bold tabular-nums">
          Rating {formatScore(rating)}
          {change !== null && changeText(change)}
        </p>
        <DivisionBadge division={division} />
      </div>
      {news && <p className="mt-1 text-base font-bold">{news}</p>}
    </div>
  );
}
