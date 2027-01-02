import { findPlayer } from '../match/matchText';
import type { ModeProps } from './index';
import { LiveNote } from './LiveNote';

/** How many are still in. The screen itself tells one who is not that they are watching. */
export function StandingStatus({ match }: ModeProps) {
  const left = match.players.filter((player) => !player.left && player.eliminatedRound === null);

  return (
    <p
      role="status"
      className="rounded-control bg-sunken/90 px-4 py-1.5 text-center font-extrabold text-ink"
    >
      {left.length} {left.length === 1 ? 'player' : 'players'} left
    </p>
  );
}

/** Who the round put out. */
export function StandingRoundNote({ match }: ModeProps) {
  const out = match.result?.guesses.filter((guess) => guess.eliminated) ?? [];
  if (out.length === 0) return null;

  return (
    <LiveNote className="mt-3 text-xl font-extrabold">
      {out.map(({ playerId }) => (
        <p key={playerId}>{findPlayer(match, playerId)?.nickname} is out.</p>
      ))}
    </LiveNote>
  );
}
