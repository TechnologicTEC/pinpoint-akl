import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { formatPoints } from '../../game/text';
import { formatScore } from '../../lib/format';
import type { OnlineApi, RankedStatus } from '../../lib/onlineTypes';
import type { GameErrorCode } from '../../lib/types';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, Card, focusHeading, LoadFailed } from '../../ui';
import { actionErrorText, SERVER_LOST } from '../party/modeText';
import { DivisionBadge } from './DivisionBadge';
import { nextDivision } from './divisions';
import { SeasonBoard } from './SeasonBoard';
import { useRankedQueue, type RankedView } from './useRankedQueue';

function refusalText(code: GameErrorCode): string {
  if (code === 'match_running') return 'You’re in a party’s match. Finish it or leave it first.';
  if (code === 'no_locations') return 'Ranked duels aren’t ready yet. Check back soon.';
  return actionErrorText(code);
}

/** The rating, its division and how far the next one is. */
function Standing({ rating, division }: RankedStatus) {
  const next = nextDivision(rating);
  return (
    <div>
      <p className="font-extrabold text-ink-muted">Your rating</p>
      <p
        data-testid="ranked-rating"
        className="text-6xl leading-none font-[850] tracking-tight tabular-nums"
      >
        {formatScore(rating)}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <DivisionBadge division={division} />
        <p>{next ? `${formatPoints(next.pointsAway)} to ${next.name}` : 'The top division'}</p>
      </div>
    </div>
  );
}

/** How long the player has waited, counted on between the server's answers. */
function Waited({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const seconds = Math.max(0, Math.floor((now - since) / 1_000));
  return <p>{seconds === 1 ? '1 second so far' : `${seconds} seconds so far`}</p>;
}

type LookingProps = { view: Extract<RankedView, { status: 'looking' }>; onStop: () => void };

function Looking({ view, onStop }: LookingProps) {
  const { wait, stopping, unreachable } = view;
  return (
    <>
      <div className="mt-2 flex min-h-[1.55em] flex-wrap gap-x-4 font-bold sm:gap-x-6 tabular-nums">
        {wait && (
          <>
            <Waited since={wait.since} />
            <p>{wait.gap === null ? 'Anyone' : `Within ${formatPoints(wait.gap)}`}</p>
          </>
        )}
      </div>
      {unreachable && <Alert className="mt-4">{SERVER_LOST}</Alert>}
      <Button
        size="lg"
        variant="secondary"
        data-testid="ranked-cancel"
        className="mt-4 w-full sm:w-64"
        busy={stopping}
        onClick={onStop}
      >
        {stopping ? 'Stopping…' : 'Stop looking'}
      </Button>
      <p className="mt-4 text-ink-muted">
        Keep this tab open. The match starts by itself as soon as there is one.
      </p>
      <p className="mt-2 text-ink-muted">
        You can meet the same player at most five times in 24 hours. After that, somebody else has
        to be looking too.
      </p>
    </>
  );
}

/** The player's rating, the way into a match, and the month's board. */
function Ladder({ api, onRetry }: { api: OnlineApi; onRetry: () => void }) {
  const { view, find, stop } = useRankedQueue();
  const looking = view.status === 'looking';

  // The button that was pressed goes, and would take the focus with it.
  const wasLooking = useRef(looking);
  useEffect(() => {
    if (wasLooking.current === looking) return;
    wasLooking.current = looking;
    if (document.activeElement === document.body) focusHeading();
  }, [looking]);

  if (view.status === 'loading') {
    return (
      <p role="status" className="text-ink-muted">
        Loading your rating…
      </p>
    );
  }

  if (view.status === 'failed') {
    return (
      <LoadFailed what="Your rating" onRetry={onRetry} />
    );
  }

  return (
    <div className="max-w-3xl">
      <Card as="section" aria-label="Your next match">
        {view.standing && <Standing {...view.standing} />}
        <div className="mt-5 border-t border-line pt-5 first:mt-0 first:border-0 first:pt-0">
          {/* Always here, so that what comes in it is read out. The seconds and the gap are not. */}
          <p role="status" aria-label="Queue" className="text-xl leading-tight font-extrabold sm:text-2xl">
            {looking && 'Looking for an opponent…'}
          </p>
          {view.status === 'looking' && <Looking view={view} onStop={stop} />}
          {view.status === 'idle' && (
            <>
              <Button size="lg" data-testid="ranked-find" className="w-full sm:w-64" onClick={find}>
                Find a match
              </Button>
              {view.error && <Alert className="mt-4">{refusalText(view.error)}</Alert>}
            </>
          )}
          {view.status === 'matched' && (
            <>
              <p className="text-lg font-bold">You left a match that is still going.</p>
              <Link
                to={`/party/${view.code}`}
                className="mt-4 inline-flex min-h-14 w-full items-center justify-center rounded-control bg-accent px-7 text-lg font-bold text-on-accent no-underline transition-colors duration-150 hover:bg-accent-hover active:bg-accent-pressed sm:w-64"
              >
                Back to your match
              </Link>
            </>
          )}
        </div>
      </Card>
      <div className="mt-10">
        <SeasonBoard api={api} />
      </div>
    </div>
  );
}

export function RankedPage() {
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Ranked duels</h1>
      <p className="mt-3 max-w-[52ch] text-lg text-ink-muted">
        Two players, the same Auckland streets and 60 seconds a round: win and your rating goes up,
        lose and it goes down. Leaving a match counts as a loss.
      </p>
      <p className="mt-3 max-w-[60ch] text-ink-muted">
        If Street View isn’t available for you in a match, the first two times in 24 hours the match
        is called off and no rating changes. After that, it counts as a loss.
      </p>
      <div className="mt-8">
        <RequireOnline phase4>
          {(api) => (
            <Ladder key={attempt} api={api} onRetry={() => setAttempt((count) => count + 1)} />
          )}
        </RequireOnline>
      </div>
    </div>
  );
}
