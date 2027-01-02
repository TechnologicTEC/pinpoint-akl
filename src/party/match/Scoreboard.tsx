import { formatScore } from '../../lib/format';
import type { MatchPlayer, MatchState } from '../../lib/partyTypes';
import { cx } from '../../ui';
import { initialOf, mineFirst } from './matchText';
import { colourFor, indexOfPlayer } from './playerColours';
import { Strip } from './Strip';

type PlayerBadgeProps = {
  match: MatchState;
  playerId: string;
  /** Smaller on a phone, where there is a row of them. */
  inStrip?: boolean;
};

/** A player's initial in their colour, as it is on their pin. Always beside their name. */
export function PlayerBadge({ match, playerId, inStrip = false }: PlayerBadgeProps) {
  const index = indexOfPlayer(match, playerId);
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: colourFor(index) }}
      className={cx(
        'grid size-7 shrink-0 place-items-center rounded-full border-2 border-sand-50 pt-0.5 text-sm leading-none font-extrabold text-sand-50',
        inStrip && 'max-md:size-6 max-md:text-xs',
      )}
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

type PlayerNameProps = { nickname: string; isMe: boolean; className?: string };

/** A name in a strip of players. A phone has room for a few letters of it, so there you are 'You'. */
export function PlayerName({ nickname, isMe, className }: PlayerNameProps) {
  if (!isMe) return <span className={cx('truncate font-extrabold', className)}>{nickname}</span>;
  return (
    <>
      <span className={cx('font-extrabold md:hidden', className)}>You</span>
      <span className={cx('truncate font-extrabold max-md:hidden', className)}>{nickname}</span>
      <span className="text-ink-muted max-md:hidden">(you)</span>
    </>
  );
}

type ScoreboardProps = {
  match: MatchState;
  me: string;
  /** Who has the lobby open. */
  onlineIds: string[];
};

/** Everyone in the match, in a strip, you first: their total, and a tick once they have guessed. */
export function Scoreboard({ match, me, onlineIds }: ScoreboardProps) {
  // Without the player's own id in it, the list has not come yet.
  const presenceKnown = onlineIds.includes(me);

  function absence({ playerId, left, eliminatedRound }: MatchPlayer): string | null {
    if (left) return 'left';
    if (eliminatedRound !== null) return 'out';
    return presenceKnown && !onlineIds.includes(playerId) ? 'away' : null;
  }

  return (
    <Strip label="Players" count={match.players.length}>
      {mineFirst(match.players, me).map((player) => {
        const { playerId, nickname, totalScore, hasGuessed } = player;
        const gone = absence(player);
        const out = player.eliminatedRound !== null;
        return (
          <li
            key={playerId}
            data-testid="match-player"
            className="flex items-center gap-1.5 rounded-control bg-sunken/90 py-1 pr-1.5 pl-1 text-ink md:gap-2 md:pr-2 md:pl-1.5"
          >
            <span className="relative">
              <PlayerBadge match={match} playerId={playerId} inStrip />
              {hasGuessed && <GuessedTick />}
            </span>
            <div className="min-w-0 leading-tight max-md:text-[0.8125rem]">
              <p className="flex gap-1">
                <PlayerName
                  nickname={nickname}
                  isMe={playerId === me}
                  className={cx(
                    'max-w-13 md:max-w-28',
                    gone && 'text-ink-muted',
                    out && 'line-through',
                  )}
                />
              </p>
              {/* What does not fit beside the score goes under it. */}
              <p className="flex flex-wrap gap-x-1.5 tabular-nums">
                {formatScore(totalScore)}
                {gone && <span className="text-ink-muted">{gone}</span>}
              </p>
            </div>
          </li>
        );
      })}
    </Strip>
  );
}
