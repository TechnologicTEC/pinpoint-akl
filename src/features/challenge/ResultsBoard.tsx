import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { formatScore } from '../../lib/format';
import type { ChallengeResults, OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { Alert, Button, cx } from '../../ui';

type Outcome = { attempt: number; results: ChallengeResults } | { attempt: number; error: unknown };

// Tight on a phone, so that a row with five rounds and its total fits across.
const HEAD = 'px-[3px] py-2 text-sm font-bold text-ink-muted first:pl-2 last:pr-2 sm:px-3';
const CELL = 'px-[3px] py-1 first:pl-2 last:pr-2 sm:px-3';
// Should a long nickname still push it off a phone, the total stays in view over the rounds.
const TOTAL = 'text-right max-sm:sticky max-sm:right-0 max-sm:bg-inherit';

function Table({
  results: { challenge, entries },
  labelledBy,
}: {
  results: ChallengeResults;
  labelledBy: string;
}) {
  const rounds = Array.from({ length: challenge.settings.rounds }, (_, index) => index + 1);
  return (
    // A long nickname can make it wider than a phone, so it scrolls sideways, by keyboard too. It
    // is positioned, so that what only a screen reader hears does not widen the page.
    <div
      role="region"
      aria-labelledby={labelledBy}
      tabIndex={0}
      className="relative mt-3 overflow-x-auto rounded-card border border-line bg-surface"
    >
      <table
        aria-labelledby={labelledBy}
        className="w-full text-[0.8125rem] tabular-nums sm:text-base"
      >
        <thead className="border-b border-line">
          <tr className="bg-surface">
            <th scope="col" className={cx(HEAD, 'text-right')}>
              <span className="max-sm:sr-only">Rank</span>
              <span aria-hidden="true" className="sm:hidden">
                #
              </span>
            </th>
            <th scope="col" className={cx(HEAD, 'text-left')}>
              Player
            </th>
            {rounds.map((round) => (
              <th key={round} scope="col" className={cx(HEAD, 'text-right')}>
                <span aria-hidden="true">R{round}</span>
                <span className="sr-only">Round {round}</span>
              </th>
            ))}
            <th scope="col" className={cx(HEAD, TOTAL)}>
              Total
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {entries.map(({ rank, playerId, nickname, roundScores, totalScore, isMe }) => (
            <tr
              key={playerId}
              aria-current={isMe || undefined}
              className={isMe ? 'bg-surface-selected' : 'bg-surface'}
            >
              <td className={cx(CELL, 'text-right')}>{rank}</td>
              <th scope="row" className={cx(CELL, 'text-left font-bold')}>
                <Link to={`/profile/${playerId}`} className="inline-flex min-h-11 items-center">
                  {nickname}
                </Link>
                {isMe && <span className="font-normal text-ink-muted"> (you)</span>}
              </th>
              {rounds.map((round) => (
                <td key={round} className={cx(CELL, 'text-right')}>
                  {formatScore(roundScores[round - 1])}
                </td>
              ))}
              <td className={cx(CELL, TOTAL, 'font-extrabold')}>{formatScore(totalScore)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Everyone who has finished a challenge, best first. Only for its creator and those who have
 * finished it: anyone else is shown nothing.
 */
export function ResultsBoard({ api, slug }: { api: OnlineApi; slug: string }) {
  const headingId = useId();
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.challengeResults(slug).then(
      (results) => {
        if (current) setOutcome({ attempt, results });
      },
      (error: unknown) => {
        if (current) setOutcome({ attempt, error });
      },
    );
    return () => {
      current = false;
    };
  }, [api, slug, attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  if (outcome?.attempt !== attempt) {
    return (
      <p role="status" className="mt-8 text-ink-muted">
        Loading results…
      </p>
    );
  }

  if ('error' in outcome) {
    if (outcome.error instanceof GameError && outcome.error.code === 'not_allowed') return null;
    return (
      <Alert className="mt-8 max-w-xl">
        <p>The results didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </Alert>
    );
  }

  return (
    <div data-testid="results-board" className="mt-8 max-w-3xl">
      <h2 id={headingId}>Results</h2>
      {outcome.results.entries.length === 0 ? (
        <p className="mt-3 text-ink-muted">No one has finished it yet.</p>
      ) : (
        <Table results={outcome.results} labelledBy={headingId} />
      )}
    </div>
  );
}
