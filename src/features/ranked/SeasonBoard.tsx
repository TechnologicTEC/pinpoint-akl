import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatScore } from '../../lib/format';
import type { OnlineApi, RankedBoard, RankedEntry } from '../../lib/onlineTypes';
import { Alert, Button, cx } from '../../ui';
import { DivisionBadge } from './DivisionBadge';

const monthFormat = new Intl.DateTimeFormat('en-NZ', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** '2027-01' as 'January 2027'. */
const monthName = (season: string) => monthFormat.format(new Date(`${season}-01T00:00:00Z`));

function EntryRow({ entry }: { entry: RankedEntry }) {
  const { rank, playerId, nickname, rating, division, played, won, isMe } = entry;
  return (
    <tr aria-current={isMe || undefined} className={cx(isMe && 'bg-surface-selected')}>
      <td className="py-1 pr-3 pl-2 text-ink-muted">{rank}</td>
      <th scope="row" className="py-1 pr-3">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link
            to={`/profile/${playerId}`}
            className="inline-flex min-h-11 items-center rounded-sm wrap-anywhere"
          >
            {nickname}
          </Link>
          {isMe && (
            <span className="rounded-full bg-selected px-2 text-xs text-on-selected">You</span>
          )}
          <DivisionBadge division={division} className="max-sm:mb-1" />
        </span>
      </th>
      <td className="py-1 pr-3 text-right font-black">{formatScore(rating)}</td>
      <td className="py-1 pr-3 text-right text-ink-muted">{played}</td>
      <td className="py-1 pr-2 text-right text-ink-muted">{won}</td>
    </tr>
  );
}

function BoardTable({ entries, me }: Pick<RankedBoard, 'entries' | 'me'>) {
  return (
    <table className="mt-4 w-full border-y border-line text-left">
      <caption className="sr-only">Highest ratings this month</caption>
      <thead className="border-b border-line text-sm text-ink-muted">
        <tr>
          <th scope="col" className="w-0 py-2 pr-3 pl-2">
            Rank
          </th>
          <th scope="col" className="py-2 pr-3">
            Player
          </th>
          <th scope="col" className="w-0 py-2 pr-3 text-right">
            Rating
          </th>
          <th scope="col" className="w-0 py-2 pr-3 text-right">
            Played
          </th>
          <th scope="col" className="w-0 py-2 pr-2 text-right">
            Won
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line tabular-nums">
        {entries.map((entry) => (
          <EntryRow key={entry.playerId} entry={entry} />
        ))}
      </tbody>
      {me && !entries.some((entry) => entry.isMe) && (
        // Apart from the rest: there are players between.
        <tbody className="border-t-4 border-line tabular-nums">
          <EntryRow entry={me} />
        </tbody>
      )}
    </table>
  );
}

type Outcome = { attempt: number; board: RankedBoard | null };

/** The month's highest ratings, and where the player stands among them. */
export function SeasonBoard({ api }: { api: OnlineApi }) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.rankedBoard().then(
      (board) => {
        if (current) setOutcome({ attempt, board });
      },
      () => {
        if (current) setOutcome({ attempt, board: null });
      },
    );
    return () => {
      current = false;
    };
  }, [api, attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  if (outcome?.attempt !== attempt) {
    return (
      <p role="status" className="text-ink-muted">
        Loading the board…
      </p>
    );
  }

  if (!outcome.board) {
    return (
      <Alert className="max-w-xl">
        <p>The board didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt(attempt + 1)}>
          Try again
        </Button>
      </Alert>
    );
  }

  const { season, entries, me } = outcome.board;
  return (
    <section data-testid="ranked-board" aria-labelledby="ranked-season">
      <h2 id="ranked-season">{monthName(season)}</h2>
      {entries.length > 0 ? (
        <BoardTable entries={entries} me={me} />
      ) : (
        <p className="mt-3 text-ink-muted">
          Nobody has finished a ranked match this month. Be the first.
        </p>
      )}
    </section>
  );
}
