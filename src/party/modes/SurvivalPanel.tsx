import type { RoundGuess } from '../../lib/partyTypes';
import { cx } from '../../ui';
import { findPlayer } from '../match/matchText';
import { PlayerBadge } from '../match/Scoreboard';
import type { ModeProps } from './index';

const LIVES = 3;
const FARTHEST_FROM_ROUND = 6;

function livesText(lives: number): string {
  if (lives === 0) return 'No lives';
  return lives === 1 ? '1 life' : `${lives} lives`;
}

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

/** Everyone's lives while a round is played. */
export function SurvivalStatus({ match, me }: ModeProps) {
  return (
    <ul
      role="list"
      aria-label="Lives"
      className="flex max-w-full gap-1 overflow-x-auto p-1 text-sm md:flex-wrap md:justify-center"
    >
      {match.players.map(({ playerId, nickname, lives }) => (
        <li
          key={playerId}
          className="flex shrink-0 items-center gap-2 rounded-control bg-sunken/90 px-2 py-1 text-ink"
        >
          <span className="flex gap-1">
            <span className="max-w-24 truncate font-extrabold">{nickname}</span>
            {playerId === me && <span className="text-ink-muted max-md:sr-only">(you)</span>}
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

const reach = ({ distanceM }: RoundGuess) => distanceM ?? Infinity; // no guess is the farthest

/**
 * Who lost a life for the farthest pin. The snapshot does not say why a life went, but the
 * farthest pin among those still in always costs one, so it is the farthest of those that did.
 */
function farthestOf(roundNo: number, guesses: RoundGuess[]): string[] {
  if (roundNo < FARTHEST_FROM_ROUND) return [];
  const lost = guesses.filter((guess) => guess.lifeLost);
  const farthest = Math.max(...lost.map(reach));
  return lost.filter((guess) => reach(guess) === farthest).map((guess) => guess.playerId);
}

/** Where the street was, and who knew. The map beside it draws the suburb. */
export function SurvivalRoundNote({ match }: ModeProps) {
  const { result } = match;
  if (!result) return null;
  const farthest = farthestOf(result.roundNo, result.guesses);

  return (
    <div className="mt-3">
      {result.actualSuburb && (
        <p role="status" className="text-xl font-extrabold">
          That was {result.actualSuburb.name}.
        </p>
      )}
      <ul role="list" aria-label="Right or wrong suburb" className="mt-2 flex flex-wrap gap-1.5">
        {result.guesses.map(({ playerId, correct }) => (
          <li
            key={playerId}
            data-testid="suburb-mark"
            className="flex items-center gap-1.5 rounded-control bg-sunken/90 py-1 pr-2 pl-1.5 font-extrabold"
          >
            <PlayerBadge match={match} playerId={playerId} />
            <span className="break-all">{findPlayer(match, playerId)?.nickname}</span>
            <RightOrWrong right={correct === true} />
            {farthest.includes(playerId) && <span className="font-bold">farthest pin</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
