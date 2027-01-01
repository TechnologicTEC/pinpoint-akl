import { findPlayer } from '../match/matchText';
import type { ModeProps } from './index';

/** How many are still in, and for one who is not, that they are watching now. */
export function StandingStatus({ match, me }: ModeProps) {
  const left = match.players.filter((player) => !player.left && player.eliminatedRound === null);
  const out = findPlayer(match, me)?.eliminatedRound != null;

  return (
    <div role="status" className="rounded-control bg-sunken/90 px-4 py-1.5 text-center text-ink">
      <p className="font-extrabold">
        {left.length} {left.length === 1 ? 'player' : 'players'} left
      </p>
      {out && <p>You’re out. Watching the rest.</p>}
    </div>
  );
}

/** Who the round put out. */
export function StandingRoundNote({ match }: ModeProps) {
  const out = match.result?.guesses.filter((guess) => guess.eliminated) ?? [];
  if (out.length === 0) return null;

  return (
    <div role="status" className="mt-3 text-xl font-extrabold">
      {out.map(({ playerId }) => (
        <p key={playerId}>{findPlayer(match, playerId)?.nickname} is out.</p>
      ))}
    </div>
  );
}
