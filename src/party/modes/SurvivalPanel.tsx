import { cx } from '../../ui';
import { farthestOf, isSpared, LIVES, livesText, lossText } from '../match/lives';
import { findPlayer, mineFirst } from '../match/matchText';
import { PlayerBadge, PlayerName } from '../match/Scoreboard';
import type { ModeProps } from './index';
import { LiveNote } from './LiveNote';
import { StandingRoundNote } from './StandingPanel';

/** Three marks, filled for each life left and hollow for each lost. */
function Lives({ lives }: { lives: number }) {
  return (
    <span data-testid="lives" role="img" aria-label={livesText(lives)} className="flex gap-0.5">
      {Array.from({ length: LIVES }, (_, index) => (
        <span
          key={index}
          data-full={index < lives || undefined}
          className={cx(
            'size-3 rounded-full border-2',
            index < lives ? 'border-selected bg-selected' : 'border-line-strong',
          )}
        />
      ))}
    </span>
  );
}

/** Everyone's lives while a round is played, yours first. */
export function SurvivalStatus({ match, me }: ModeProps) {
  return (
    <ul
      role="list"
      aria-label="Lives"
      className="flex max-w-full gap-1 overflow-x-auto p-1 text-sm md:flex-wrap md:justify-center"
    >
      {mineFirst(match.players, me).map(({ playerId, nickname, lives }) => (
        <li
          key={playerId}
          className="flex shrink-0 items-center gap-2 rounded-control bg-sunken/90 px-2 py-1 text-ink"
        >
          <span className="flex gap-1">
            <PlayerName nickname={nickname} isMe={playerId === me} className="max-w-24" />
          </span>
          <Lives lives={lives ?? 0} />
        </li>
      ))}
    </ul>
  );
}

/** A tick or a cross, which differ in shape as well as in colour. */
function RightOrWrong({ right }: { right: boolean }) {
  return (
    <svg
      role="img"
      aria-label={right ? 'Right' : 'Wrong'}
      viewBox="0 0 20 20"
      className="size-5 shrink-0"
    >
      <circle cx="10" cy="10" r="10" className={right ? 'fill-selected' : 'fill-sand-50'} />
      <path
        d={right ? 'M5.5 10.5l3 3 6-6.5' : 'M6.5 6.5l7 7M13.5 6.5l-7 7'}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={right ? 'stroke-on-selected' : 'stroke-accent'}
      />
    </svg>
  );
}

/** Where the street was, who knew and what it cost. The map beside it draws the suburb. */
export function SurvivalRoundNote({ match, me }: ModeProps) {
  const { result } = match;
  if (!result) return null;
  const farthest = farthestOf(match);

  return (
    <div className="mt-3">
      {result.actualSuburb && (
        <LiveNote className="text-xl font-extrabold">That was {result.actualSuburb.name}.</LiveNote>
      )}
      <StandingRoundNote match={match} me={me} />
      <ul role="list" aria-label="Suburbs and lives" className="mt-2 flex flex-wrap gap-1.5">
        {result.guesses.map((guess) => {
          const { playerId, correct, livesLost } = guess;
          const player = findPlayer(match, playerId);
          return (
            <li
              key={playerId}
              data-testid="suburb-mark"
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-control bg-sunken/90 py-1 pr-2.5 pl-1.5"
            >
              <PlayerBadge match={match} playerId={playerId} />
              <span className="font-extrabold break-all">{player?.nickname}</span>
              <RightOrWrong right={correct === true} />
              {farthest.includes(playerId) && <span className="font-bold">farthest pin</span>}
              {livesLost !== null && livesLost > 0 && (
                <span className="font-bold">loses {lossText(livesLost)}</span>
              )}
              {isSpared(match, guess) && <span className="font-bold">keeps their last life</span>}
              <Lives lives={player?.lives ?? 0} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
