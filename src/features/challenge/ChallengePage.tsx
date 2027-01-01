import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { formatScore } from '../../lib/format';
import type { ChallengeInfo, OnlineApi } from '../../lib/onlineTypes';
import { MAX_ROUND_SCORE } from '../../lib/scoring';
import { GameError, type GameSettings, type Movement } from '../../lib/types';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, Card, MapLocator } from '../../ui';
import { useStartGame } from '../play/useStartGame';
import { ResultsBoard } from './ResultsBoard';
import { shareLink } from './shareLink';

const MOVEMENT_LABELS: Record<Movement, string> = {
  move: 'Moving',
  nomove: 'No moving',
  nmpz: 'Fixed view',
};

function timeLimitLabel(seconds: number | null): string {
  if (seconds === null) return 'Off';
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}

const dateParts = new Intl.DateTimeFormat('en-NZ', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Pacific/Auckland',
});

/** 'Saturday 2 January', for an Auckland calendar date such as '2027-01-02'. */
export function AucklandDate({ date }: { date: string }) {
  // Around noon in Auckland, so that daylight saving cannot move it to another day.
  const parts = dateParts.formatToParts(new Date(`${date}T12:00:00+12:00`));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part('weekday')} ${part('day')} ${part('month')}`;
}

/** The map and settings that everyone plays the challenge with. */
function Terms({ map, settings }: { map: ChallengeInfo['map']; settings: GameSettings }) {
  const terms = [
    ['Map', map.name],
    ['Movement', MOVEMENT_LABELS[settings.movement]],
    ['Round timer', timeLimitLabel(settings.timeLimitS)],
    ['Rounds', settings.rounds],
  ];
  return (
    <div className="mt-5 flex items-start gap-5">
      <MapLocator bounds={map.bounds} className="w-[4.5rem]" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1">
        {terms.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-ink-muted">{term}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Starts the player's one game on the challenge, or goes back to it. */
function PlayButton({
  challenge: { slug, map, settings },
  label,
  testId,
  onFailed,
}: {
  challenge: ChallengeInfo;
  label: string;
  testId: string;
  onFailed: () => void;
}) {
  const { start, starting, error } = useStartGame();

  // The game may have been finished in another tab since the page asked about it.
  useEffect(() => {
    if (error) onFailed();
  }, [error, onFailed]);

  return (
    <div className="mt-6">
      <Button
        size="lg"
        data-testid={testId}
        className="w-full sm:w-auto"
        busy={starting}
        onClick={() => start(map.slug, settings, slug)}
      >
        {starting ? 'Starting…' : label}
      </Button>
      {error && <Alert className="mt-4">{error}</Alert>}
    </div>
  );
}

type Outcome = { challenge: ChallengeInfo } | { error: unknown };

type ChallengeViewProps = {
  api: OnlineApi;
  /** Left out for today's daily. */
  slug?: string;
  /** What heads the panel, above the map and settings. */
  intro: (challenge: ChallengeInfo) => ReactNode;
  playLabel: string;
  playTestId: string;
};

/**
 * One challenge as the player stands with it: to be played, under way, or finished with
 * everyone's results. It asks the server each time it is opened.
 */
export function ChallengeView({ api, slug, intro, playLabel, playTestId }: ChallengeViewProps) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const name = slug === undefined ? 'daily' : 'challenge';

  useEffect(() => {
    let current = true;
    (slug === undefined ? api.getDaily() : api.getChallenge(slug)).then(
      (challenge) => {
        if (current) setOutcome({ challenge });
      },
      (error: unknown) => {
        // A failure to ask again leaves what is already on the page.
        if (current) setOutcome((had) => (had && 'challenge' in had ? had : { error }));
      },
    );
    return () => {
      current = false;
    };
  }, [api, slug, attempt]);

  if (!outcome) {
    return (
      <p role="status" className="text-ink-muted">
        {slug === undefined ? 'Loading today’s daily…' : 'Loading the challenge…'}
      </p>
    );
  }

  if ('error' in outcome) {
    // Only the daily can find its map short of locations: a challenge has had its own from the start.
    if (outcome.error instanceof GameError && outcome.error.code === 'no_locations') {
      return (
        <Card className="max-w-xl">
          <p role="status">
            The daily opens once the All Auckland map is ready. Until then, there are solo games.
          </p>
          <Link to="/play" className="mt-2 inline-flex min-h-11 items-center font-bold">
            Play a solo game
          </Link>
        </Card>
      );
    }
    const unknown =
      outcome.error instanceof GameError && outcome.error.code === 'unknown_challenge';
    return (
      <Alert className="max-w-xl">
        <p>
          {unknown ? 'That challenge link doesn’t lead anywhere.' : `The ${name} didn’t load.`}
        </p>
        {unknown ? (
          <Link to="/play" className="inline-flex min-h-11 items-center font-bold">
            Play a solo game
          </Link>
        ) : (
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setOutcome(null);
              reload();
            }}
          >
            Try again
          </Button>
        )}
      </Alert>
    );
  }

  const { challenge } = outcome;
  const { myGame, settings } = challenge;
  const finished = myGame?.status === 'finished';

  return (
    <>
      <Card className="max-w-xl">
        {intro(challenge)}
        <Terms map={challenge.map} settings={settings} />
        {finished ? (
          <p className="mt-6 text-xl font-extrabold tabular-nums">
            You scored {formatScore(myGame.totalScore)} out of{' '}
            {formatScore(settings.rounds * MAX_ROUND_SCORE)}.
          </p>
        ) : (
          <PlayButton
            challenge={challenge}
            label={myGame ? 'Carry on' : playLabel}
            testId={playTestId}
            onFailed={reload}
          />
        )}
      </Card>
      {(challenge.isCreator || finished) && <ResultsBoard api={api} slug={challenge.slug} />}
    </>
  );
}

/** The link for the creator to send, in a field for browsers that refuse the clipboard. */
function ShareLink({ slug }: { slug: string }) {
  const fieldId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const link = shareLink(slug);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Link copied.');
    } catch {
      fieldRef.current?.focus();
      fieldRef.current?.select();
      setMessage('The link is selected. Copy it from the box.');
    }
  }

  return (
    <div className="mt-4">
      <label htmlFor={fieldId} className="block font-extrabold">
        Challenge link
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          ref={fieldRef}
          id={fieldId}
          readOnly
          value={link}
          className="min-h-11 min-w-0 flex-1 basis-56 rounded-control border border-line-strong bg-sunken px-3 text-ink"
        />
        <Button variant="secondary" data-testid="challenge-copy" onClick={() => void copy()}>
          Copy link
        </Button>
      </div>
      {/* Always here, so that what appears in it is read out. */}
      <p role="status" className="mt-1 text-sm text-ink-muted">
        {message}
      </p>
    </div>
  );
}

function heading({ dailyDate, creatorNickname, isCreator }: ChallengeInfo): ReactNode {
  if (dailyDate) {
    return (
      <>
        The daily challenge for <AucklandDate date={dailyDate} />
      </>
    );
  }
  if (isCreator) return 'Set by you';
  return creatorNickname ? `Set by ${creatorNickname}` : 'Set by a player who has since left';
}

function playerCount(players: number): string {
  if (players === 0) return 'No one has played it yet';
  return `${formatScore(players)} ${players === 1 ? 'player' : 'players'} so far`;
}

function Intro({ challenge }: { challenge: ChallengeInfo }) {
  return (
    <>
      <h2>{heading(challenge)}</h2>
      <p className="mt-1 text-ink-muted">{playerCount(challenge.players)}</p>
      {challenge.isCreator && <ShareLink slug={challenge.slug} />}
    </>
  );
}

export function ChallengePage() {
  const { slug = '' } = useParams();

  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Challenge</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        The same streets for everyone who has the link, with one go each.
      </p>
      <div className="mt-8">
        <RequireOnline>
          {(api) => (
            // Another link starts the panel afresh.
            <ChallengeView
              key={slug}
              api={api}
              slug={slug}
              intro={(challenge) => <Intro challenge={challenge} />}
              playLabel="Play this challenge"
              playTestId="challenge-play"
            />
          )}
        </RequireOnline>
      </div>
    </div>
  );
}

export default ChallengePage;
