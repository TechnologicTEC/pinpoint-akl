import { formatScore } from '../../lib/format';
import type { MatchPlayer, MatchState } from '../../lib/partyTypes';
import { cx } from '../../ui';
import { initialOf } from './matchText';
import { colourFor, indexOfPlayer } from './playerColours';

/** A player's initial in their colour, as it is on their pin. Always beside their name. */
export function PlayerBadge({ match, playerId }: { match: MatchState; playerId: string }) {
  const index = indexOfPlayer(match, playerId);
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: colourFor(index) }}
      className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-sand-50 pt-0.5 text-sm leading-none font-extrabold text-sand-50"
    >
      {initialOf(match.players[index]?.nickname ?? '')}
    </span>
  );
}

function GuessedTick() {
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="absolute -right-1.5 -bottom-1.5 size-5 rounded-full border-2 border-sunken"
      >
        <circle cx="10" cy="10" r="9" className="fill-selected" />
        <path
          d="M5.8 10.4l2.9 2.9 5.5-6"
          fill="none"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-on-selected"
        />
      </svg>
      <span className="sr-only">has guessed</span>
    </>
  );
}

type ScoreboardProps = {
  match: MatchState;
  me: string;
  /** Who has the lobby open. */
  onlineIds: string[];
};

/** Everyone in the match, in a strip: their total, and a tick once they have guessed. */
export function Scoreboard({ match, me, onlineIds }: ScoreboardProps) {
  // Without the player's own id in it, the list has not come yet.
  const presenceKnown = onlineIds.includes(me);

  function absence({ playerId, left, eliminatedRound }: MatchPlayer): string | null {
    if (left) return 'left';
    if (eliminatedRound !== null) return 'out';
    return presenceKnown && !onlineIds.includes(playerId) ? 'away' : null;
  }

  return (
    <ul
      role="list"
      aria-label="Players"
      className="flex max-w-full gap-1 overflow-x-auto p-1 text-sm md:gap-1.5 md:flex-wrap md:justify-center"
    >
      {match.players.map((player) => {
        const { playerId, nickname, totalScore, hasGuessed } = player;
        const gone = absence(player);
        const out = player.eliminatedRound !== null;
        return (
          <li
            key={playerId}
            data-testid="match-player"
            className="flex shrink-0 items-center gap-2 rounded-control bg-sunken/90 py-1 pr-2 pl-1.5 text-ink"
          >
            <span className="relative">
              <PlayerBadge match={match} playerId={playerId} />
              {hasGuessed && <GuessedTick />}
            </span>
            <div className="leading-tight">
              <p className="flex gap-1">
                <span
                  className={cx(
                    'max-w-13 truncate md:max-w-28 font-extrabold',
                    gone && 'text-ink-muted',
                    out && 'line-through',
                  )}
                >
                  {nickname}
                </span>
                {playerId === me && <span className="text-ink-muted max-md:sr-only">(you)</span>}
              </p>
              <p className="tabular-nums">
                {formatScore(totalScore)}
                {gone && <span className="ml-1.5 text-ink-muted">{gone}</span>}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
