import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { formatScore } from '../../lib/format';
import type { ChallengeResults, OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { Alert, Button, cx } from '../../ui';

type Outcome = { attempt: number; results: ChallengeResults } | { attempt: number; error: unknown };

const HEAD = 'px-2 py-2 text-sm font-bold text-ink-muted sm:px-3';
const CELL = 'px-2 py-1 sm:px-3';
// Five rounds do not fit across a phone. There they go on a line under the player instead.
const ROUND = 'text-right max-sm:hidden';

function Table({
  results: { challenge, entries },
  labelledBy,
}: {
  results: ChallengeResults;
  labelledBy: string;
}) {
  const rounds = Array.from({ length: challenge.settings.rounds }, (_, index) => index + 1);
  return (
    // Should it still be wider than the screen it scrolls sideways, by keyboard too. It is
    // positioned, so that what only a screen reader hears does not widen the page.
    <div
      role="region"
      aria-labelledby={labelledBy}
      tabIndex={0}
      className="relative mt-3 overflow-x-auto rounded-card border border-line bg-surface"
    >
      <table
        aria-labelledby={labelledBy}
        className="w-full text-sm tabular-nums sm:text-base"
      >
        <thead className="border-b border-line">
          <tr>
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
              <th key={round} scope="col" className={cx(HEAD, ROUND)}>
                <span aria-hidden="true">R{round}</span>
                <span className="sr-only">Round {round}</span>
              </th>
            ))}
            <th scope="col" className={cx(HEAD, 'text-right')}>
              Total
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {entries.map(({ rank, playerId, nickname, roundScores, totalScore, isMe }) => (
            <tr
              key={playerId}
              aria-current={isMe || undefined}
              className={cx(isMe && 'bg-surface-selected')}
            >
              <td className={cx(CELL, 'text-right')}>{rank}</td>
              <th scope="row" className={cx(CELL, 'text-left font-bold')}>
                <Link to={`/profile/${playerId}`} className="inline-flex min-h-11 items-center">
                  {nickname}
                </Link>
                {isMe && <span className="font-normal text-ink-muted"> (you)</span>}
                <span
                  data-testid="phone-rounds"
                  className="flex flex-wrap gap-x-2 pb-1 text-xs font-normal text-ink-muted sm:hidden"
                >
                  <span className="sr-only">Rounds: </span>
                  {rounds.map((round) => (
                    <span key={round}>{formatScore(roundScores[round - 1])} </span>
                  ))}
                </span>
              </th>
              {rounds.map((round) => (
                <td key={round} className={cx(CELL, ROUND)}>
                  {formatScore(roundScores[round - 1])}
                </td>
              ))}
              <td className={cx(CELL, 'text-right font-extrabold')}>{formatScore(totalScore)}</td>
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
