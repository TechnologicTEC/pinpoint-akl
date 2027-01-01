import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatScore } from '../../lib/format';
import type { GameListItem, OnlineApi } from '../../lib/onlineTypes';
import type { GameMode } from '../../lib/types';
import { Alert, Button } from '../../ui';
import { Day } from './BadgeGrid';

const HOW_MANY = 20;

const MODE_NAMES: Record<GameMode, string> = {
  classic: 'Classic',
  daily: 'Daily',
  challenge: 'Challenge',
  streak: 'Suburb Streak',
};

/** How far the game got. A streak has neither points nor a last round. */
function progress({ mode, status, roundNo, totalRounds, totalScore }: GameListItem): string {
  const active = status === 'active';
  if (mode === 'streak') return active ? `Suburb ${roundNo}` : `Ended at suburb ${roundNo}`;
  const points = `${formatScore(totalScore)} points`;
  return active ? `Round ${roundNo} of ${totalRounds} – ${points} so far` : points;
}

function GameRow({ game }: { game: GameListItem }) {
  const titleId = `game-${game.gameId}`;
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p id={titleId} className="font-bold">
          {MODE_NAMES[game.mode]} – {game.mapName}
        </p>
        <p className="text-sm text-ink-muted">
          <Day iso={game.finishedAt ?? game.createdAt} /> – {progress(game)}
        </p>
      </div>
      <Link
        to={`/game/${game.gameId}`}
        aria-describedby={titleId}
        className="inline-flex min-h-11 shrink-0 items-center rounded-sm px-1 font-bold"
      >
        {game.status === 'active' ? 'Carry on' : 'Summary'}
      </Link>
    </li>
  );
}

type Outcome = { attempt: number; games: GameListItem[] | null };

/** The caller's latest games, newest first, as the server lists them. */
export function GameList({ api }: { api: Pick<OnlineApi, 'myGames'> }) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.myGames(HOW_MANY).then(
      (games) => {
        if (current) setOutcome({ attempt, games });
      },
      () => {
        if (current) setOutcome({ attempt, games: null });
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
        Loading your games…
      </p>
    );
  }

  if (!outcome.games) {
    return (
      <Alert className="max-w-xl">
        <p>Your games didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt(attempt + 1)}>
          Try again
        </Button>
      </Alert>
    );
  }

  if (outcome.games.length === 0) {
    return (
      <>
        <p className="text-ink-muted">No games yet.</p>
        <Link to="/play" className="inline-flex min-h-11 items-center font-bold">
          Play a game
        </Link>
      </>
    );
  }

  return (
    <ul role="list" data-testid="game-list" className="divide-y divide-line border-y border-line">
      {outcome.games.map((game) => (
        <GameRow key={game.gameId} game={game} />
      ))}
    </ul>
  );
}
