import { useState } from 'react';
import { formatScore } from '../../lib/format';
import type { MatchState, RoundResult } from '../../lib/partyTypes';
import { findPlayer, isHurried, rankingOf } from '../match/matchText';
import { FULL_HEALTH, HealthBar } from './HealthBar';
import type { ModeProps } from './index';
import { LiveNote } from './LiveNote';

type Damage = RoundResult['damage'];

type Side = {
  /** A player's id, or a team's number. */
  id: string | number;
  name: string;
  yours?: 'you' | 'yours';
  health: number;
  rating?: number;
  members?: string;
};

/** The two players of a Duel, or the two teams of a Team Duel, the caller's first. */
function sidesOf(match: MatchState, me: string): Side[] {
  const { players, teams } = match;
  const myTeam = players.find((player) => player.playerId === me)?.team;
  const sides: Side[] = teams
    ? teams.map(({ team, health }) => ({
        id: team,
        name: `Team ${team}`,
        yours: team === myTeam ? 'yours' : undefined,
        health,
        members: players
          .filter((player) => player.team === team)
          .map((player) => player.nickname)
          .join(', '),
      }))
    : players.map(({ playerId, nickname, health }) => ({
        id: playerId,
        name: nickname,
        yours: playerId === me ? 'you' : undefined,
        health: health ?? 0,
        rating: rankingOf(match, playerId)?.rating,
      }));
  return sides.toSorted((a, b) => Number(!!b.yours) - Number(!!a.yours));
}

const isHit = (side: Side, damage: Damage) =>
  side.id === damage?.toPlayer || side.id === damage?.toTeam;

function HealthBars({ match, me, damage = null }: ModeProps & { damage?: Damage }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {sidesOf(match, me).map((side) => (
        <HealthBar
          key={side.id}
          name={side.name}
          yours={side.yours}
          health={side.health}
          rating={side.rating}
          members={side.members}
          // What took a side to 0 may be more than it had left, which the snapshot does not say.
          from={
            damage && side.health > 0 && isHit(side, damage)
              ? Math.min(FULL_HEALTH, side.health + damage.amount)
              : undefined
          }
        />
      ))}
    </div>
  );
}

/**
 * Who guessed first, if that has shortened the round. Only the first guess can do that, but a
 * later snapshot does not say which of those who have guessed it was, so the name is kept.
 */
function useFirstGuesser(match: MatchState, me: string): string | undefined {
  const { players, deadline } = match;
  const hurried = isHurried(match);
  const [first, setFirst] = useState<{ deadline: string; playerId: string }>();
  const guesser = players.find((player) => player.hasGuessed);
  if (hurried && deadline && guesser && first?.deadline !== deadline) {
    setFirst({ deadline, playerId: guesser.playerId });
  }
  if (!hurried || !first || first.deadline !== deadline) return undefined;
  return first.playerId === me ? 'You' : findPlayer(match, first.playerId)?.nickname;
}

/** Both sides' health while a round is played, and who has cut it short. */
export function DuelStatus({ match, me }: ModeProps) {
  const guesser = useFirstGuesser(match, me);
  const countdown = match.mode === 'team_duel' ? 20 : 15;

  return (
    <div className="flex w-full max-w-md flex-col items-center gap-1.5 md:items-start">
      <div className="w-full">
        <HealthBars match={match} me={me} />
      </div>
      {match.multiplier > 1 && (
        <p className="rounded-control bg-sunken/90 px-3 py-0.5 font-extrabold text-ink">
          Damage ×{match.multiplier}
        </p>
      )}
      {/* Always here, so that the line is read out as it appears. */}
      <p
        role="status"
        className="rounded-control bg-tide-700 px-4 py-1.5 text-center font-bold text-sand-50 empty:sr-only"
      >
        {guesser && `${guesser} guessed first: the clock was cut to ${countdown} seconds`}
      </p>
    </div>
  );
}

/** What the round cost, and to whom. */
export function DuelRoundNote({ match, me }: ModeProps) {
  const damage = match.result?.damage ?? null;
  const loser =
    damage && (damage.toTeam ? `Team ${damage.toTeam}` : findPlayer(match, damage.toPlayer!)?.nickname);

  return (
    <div className="mt-3">
      <LiveNote className="mb-2 text-xl font-extrabold">
        {damage && damage.amount > 0
          ? `${loser} takes ${formatScore(damage.amount)} damage`
          : 'No damage this round.'}
      </LiveNote>
      <HealthBars match={match} me={me} damage={damage} />
    </div>
  );
}
