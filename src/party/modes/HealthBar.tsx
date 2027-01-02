import type { CSSProperties } from 'react';
import { formatScore } from '../../lib/format';

/** What each side of a duel starts with. */
export const FULL_HEALTH = 6_000;

const share = (health: number) => `${(health / FULL_HEALTH) * 100}%`;

type HealthBarProps = {
  /** Whose it is: a player or a team. */
  name: string;
  /** It is the side of the player at the screen. */
  yours?: 'you' | 'yours';
  health: number;
  /** In a ranked duel, the player's. */
  rating?: number;
  /** What it was before the round: the bar falls from there. */
  from?: number;
  /** The players of a team. */
  members?: string;
};

/** A side's health: its name, the number and a bar. */
export function HealthBar(props: HealthBarProps) {
  const { name, yours, health, rating, from = health, members } = props;
  const number = `${formatScore(health)} of ${formatScore(FULL_HEALTH)}`;

  return (
    <div
      data-testid="health-bar"
      className="min-w-0 rounded-control bg-sunken/90 px-2.5 py-1.5 text-left leading-tight text-ink"
    >
      <p className="font-extrabold break-words">
        {name}
        {yours && <span className="font-bold text-ink-muted"> ({yours})</span>}
      </p>
      {rating !== undefined && (
        <p className="font-bold text-ink-muted tabular-nums">Rating {formatScore(rating)}</p>
      )}
      <p className="tabular-nums">{number}</p>
      <div
        role="progressbar"
        aria-label={`Health of ${name}`}
        aria-valuemin={0}
        aria-valuemax={FULL_HEALTH}
        aria-valuenow={health}
        aria-valuetext={number}
        className="mt-1 h-2.5 overflow-hidden rounded-full border border-line-strong bg-page"
      >
        <div
          style={{ '--from': share(from), '--to': share(health) } as CSSProperties}
          // A bar that has just appeared starts at what it was and falls to what it is.
          className="h-full w-(--to) bg-selected transition-[width] delay-300 duration-700 ease-settle motion-reduce:transition-none starting:w-(--from)"
        />
      </div>
      {members && <p className="mt-1 break-words text-ink-muted">{members}</p>}
    </div>
  );
}
