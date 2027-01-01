import type { Ref } from 'react';
import { Link } from 'react-router';
import { useStartGame } from '../features/play/useStartGame';
import { formatDistance, formatScore } from '../lib/format';
import { MAX_ROUND_SCORE } from '../lib/scoring';
import type { GameSummary } from '../lib/types';
import { Alert, Button } from '../ui';
import { Roadside } from './Roadside';
import { Sign } from './Sign';

type SummaryProps = {
  summary: GameSummary;
  /** The game is not on the server, though there is one. */
  browserOnly: boolean;
  /** For the main way on: Play again, or the link to how everyone did. */
  playAgainRef: Ref<HTMLElement>;
};

/** Where everyone's results are. A daily or a challenge can only be played once. */
function resultsPath({ challengeSlug }: GameSummary): string | null {
  // For a daily too: by now /daily may be another day's.
  return challengeSlug ? `/c/${challengeSlug}` : null;
}

/**
 * The finished game, on a distance sign with a line for each round. It must unmount when the
 * next game opens: `useStartGame` starts one game in its lifetime.
 */
export function Summary({ summary, browserOnly, playAgainRef }: SummaryProps) {
  const { map, settings, rounds, totalScore, xpGained, newBadges = [] } = summary;
  const { start, starting, error } = useStartGame();
  const results = resultsPath(summary);

  return (
    <Roadside
      data-testid="summary"
      aria-labelledby="summary-heading"
      heading={
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 id="summary-heading" className="text-xl md:text-2xl">
            Final score
          </h2>
          <p className="font-bold text-ink-muted">{map.name}</p>
        </div>
      }
      sign={
        <Sign className="px-3 py-1 md:px-4 md:py-3">
          <table className="w-full text-lg font-extrabold tabular-nums md:text-xl">
            <thead className="sr-only">
              <tr>
                <th scope="col">Round</th>
                <th scope="col">Distance</th>
                <th scope="col">Points</th>
              </tr>
            </thead>
            <tbody>
              {rounds.map(({ roundNo, distanceM, score }) => (
                <tr key={roundNo}>
                  <th scope="row" className="w-10 py-0.5 text-left md:py-1">
                    <span className="grid size-7 place-items-center rounded-full border-2 border-sand-50 bg-accent pt-0.5 text-sm leading-none">
                      {roundNo}
                    </span>
                  </th>
                  <td className="py-0.5 md:py-1">
                    {distanceM === null ? 'No guess' : formatDistance(distanceM)}
                  </td>
                  <td className="py-0.5 text-right md:py-1">{formatScore(score)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sign>
      }
    >
      <p data-testid="summary-total" className="leading-tight tabular-nums">
        <span className="text-4xl font-[850] tracking-tight md:text-5xl">
          {formatScore(totalScore)}
        </span>{' '}
        <span className="ml-1 text-lg text-ink-muted">
          / {formatScore(rounds.length * MAX_ROUND_SCORE)}
        </span>
      </p>
      {/* Only the server counts these. */}
      {xpGained !== undefined && (
        <p data-testid="summary-xp" className="mt-1 font-bold tabular-nums">
          +{formatScore(xpGained)} XP
        </p>
      )}
      {browserOnly && (
        <p data-testid="summary-local" className="mt-1 text-ink-muted">
          This game is saved only in this browser. It earns no XP and isn’t on the leaderboards.
        </p>
      )}
      {newBadges.length > 0 && (
        <ul aria-label="New badges" className="mt-2 flex flex-wrap gap-2">
          {newBadges.map(({ slug, name }) => (
            <li
              key={slug}
              data-testid="summary-badge"
              className="rounded-control border border-selected px-3 py-1 text-sm font-bold"
            >
              New badge: {name}
            </li>
          ))}
        </ul>
      )}
      {error && <Alert className="mt-3">{error}</Alert>}
      <div className="mt-4 flex items-center gap-6">
        {results ? (
          <Link
            ref={playAgainRef as Ref<HTMLAnchorElement>}
            to={results}
            data-testid="summary-results"
            className="inline-flex min-h-14 flex-1 items-center justify-center rounded-control bg-accent px-5 text-center text-lg font-bold text-on-accent no-underline transition-colors duration-150 hover:bg-accent-hover active:bg-accent-pressed"
          >
            See how everyone did
          </Link>
        ) : (
          <Button
            ref={playAgainRef as Ref<HTMLButtonElement>}
            size="lg"
            data-testid="play-again"
            className="flex-1"
            busy={starting}
            onClick={() => start(map.slug, settings)}
          >
            {starting ? 'Starting…' : 'Play again'}
          </Button>
        )}
        <Link
          to="/play"
          state={{ mapSlug: map.slug, settings }}
          data-testid="change-map"
          className="py-3 font-bold"
        >
          Change map
        </Link>
      </div>
    </Roadside>
  );
}
