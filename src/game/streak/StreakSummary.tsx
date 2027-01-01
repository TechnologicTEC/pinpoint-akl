import type { Ref } from 'react';
import { Link } from 'react-router';
import { useStartStreak } from '../../features/streak/useStartStreak';
import { formatScore } from '../../lib/format';
import { useOnline } from '../../online/OnlineProvider';
import { Alert, Button } from '../../ui';
import { Roadside } from '../Roadside';
import { Sign } from '../Sign';
import type { StreakState } from './streakMachine';
import { StreakVerdict } from './StreakResult';

type Ending = Extract<StreakState, { phase: 'ending' }>;

type StreakSummaryProps = {
  ending: Ending;
  playAgainRef: Ref<HTMLButtonElement>;
};

/**
 * The player's best streak with this game counted, or null while it is not known. The answer that
 * ended the game says; for a game finished earlier it is in the profile.
 */
function useBestStreak({ result, streak }: Ending): number | null {
  const online = useOnline();
  if (result) return result.bestStreak;
  return online.status === 'online' ? Math.max(online.profile.bestStreak, streak) : null;
}

/** How the final streak compares with the player's best, or null while that is not known. */
function useBestStreakText(ending: Ending): string | null {
  const { streak, previousBest } = ending;
  const best = useBestStreak(ending);
  if (best === null) return null;
  if (streak > 0 && streak >= best) {
    // For a game finished earlier, a new best cannot be told from a tie.
    if (previousBest === null) return 'That’s your best streak so far.';
    if (streak > previousBest) return 'That’s a new best streak.';
  }
  return `Your best streak is ${best}.`;
}

/** The final streak, what it earned and the way on. */
function EndingDetails({ ending, playAgainRef }: StreakSummaryProps) {
  const { game, streak, summary, summaryFailed } = ending;
  const { start, starting, error } = useStartStreak();
  const bestText = useBestStreakText(ending);
  const newBadges = summary?.newBadges ?? [];

  return (
    <div data-testid="streak-summary">
      <p data-testid="streak-final" className="leading-tight font-bold">
        <span className="text-lg text-ink-muted">Final streak:</span>{' '}
        <span className="text-4xl font-[850] tracking-tight tabular-nums md:text-5xl">{streak}</span>
      </p>
      {bestText && (
        <p data-testid="streak-best" className="mt-1">
          {bestText}
        </p>
      )}
      {summaryFailed ? (
        <Alert className="mt-3">
          Your XP and badges didn’t load. They are saved: reload the page to see them.
        </Alert>
      ) : (
        <p className="mt-1 font-bold tabular-nums">
          {summary ? `+${formatScore(summary.xpGained ?? 0)} XP` : 'Adding up your XP…'}
        </p>
      )}
      {newBadges.length > 0 && (
        <ul aria-label="New badges" className="mt-2 flex flex-wrap gap-2">
          {newBadges.map(({ slug, name }) => (
            <li
              key={slug}
              className="rounded-control border border-selected px-3 py-1 text-sm font-bold"
            >
              New badge: {name}
            </li>
          ))}
        </ul>
      )}
      {error && <Alert className="mt-3">{error}</Alert>}
      {/* These too come up where the guess button was on a phone. */}
      <div className="mt-4 flex items-center gap-6">
        <Button
          ref={playAgainRef}
          size="lg"
          data-testid="streak-again"
          className="flex-1"
          busy={starting}
          onClick={(event) => {
            if (event.detail <= 1) start(game.map.slug);
          }}
        >
          {starting ? 'Starting…' : 'Play again'}
        </Button>
        <Link
          to="/streak"
          className="py-3 font-bold"
          onClick={(event) => {
            if (event.detail > 1) event.preventDefault();
          }}
        >
          Change map
        </Link>
      </div>
    </div>
  );
}

/**
 * The end of a streak, under the answer that ended it when that was given just now. It must unmount
 * when the next game opens: `useStartStreak` starts one game in its lifetime.
 */
export function StreakSummary({ ending, playAgainRef }: StreakSummaryProps) {
  const details = <EndingDetails ending={ending} playAgainRef={playAgainRef} />;
  if (ending.result) return <StreakVerdict result={ending.result}>{details}</StreakVerdict>;

  return (
    <Roadside
      aria-label="Your streak"
      heading={<p className="font-bold text-ink-muted">{ending.game.map.name}</p>}
      sign={
        <Sign className="px-4 py-4 text-center md:px-5 md:py-5">
          <h2 className="text-3xl md:text-4xl">Streak over</h2>
        </Sign>
      }
    >
      {details}
    </Roadside>
  );
}
