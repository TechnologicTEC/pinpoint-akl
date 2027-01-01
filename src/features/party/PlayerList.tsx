import type { Member } from '../../lib/partyTypes';
import { Button, cx } from '../../ui';

type PlayerListProps = {
  members: Member[];
  onlineIds: string[];
  /** Whether they play in teams. */
  teams: boolean;
  /** Moves the player to the other team. */
  onTeam: (team: 1 | 2) => void;
};

export function PlayerList({ members, onlineIds, teams, onTeam }: PlayerListProps) {
  return (
    <ul role="list" className="mt-2 divide-y divide-line">
      {members.map(({ playerId, nickname, level, team, ready, isHost, isMe }) => {
        const online = onlineIds.includes(playerId);
        const otherTeam = team === 1 ? 2 : 1;
        return (
          <li
            key={playerId}
            data-testid="lobby-player"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
          >
            <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
              {/* Filled when the player is here, hollow when not. */}
              <span
                aria-hidden="true"
                title={online ? 'online' : 'away'}
                className={cx(
                  'size-3 shrink-0 rounded-full border-2',
                  online ? 'border-selected bg-selected' : 'border-ink-muted',
                )}
              />
              <span className="sr-only">{online ? 'online' : 'away'}</span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2">
                  <span className="font-extrabold break-all">{nickname}</span>
                  {isMe && <span className="text-ink-muted">(you)</span>}
                  {isHost && (
                    <span className="rounded-md border border-line-strong px-1.5 text-sm font-bold">
                      Host
                    </span>
                  )}
                </p>
                <p className="text-sm text-ink-muted">Level {level}</p>
              </div>
            </div>
            <span className={cx('text-sm', ready ? 'font-bold text-selected' : 'text-ink-muted')}>
              {ready ? 'Ready' : 'Not ready'}
            </span>
            {teams && (
              <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 pl-6">
                <span className="font-bold">{team === null ? 'No team' : `Team ${team}`}</span>
                {isMe && (
                  <Button variant="secondary" onClick={() => onTeam(otherTeam)}>
                    Switch to team {otherTeam}
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
