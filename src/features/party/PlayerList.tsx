import { useState } from 'react';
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

/** What has changed about who is here, in words. Empty when nothing has. */
function comingsAndGoings(before: Member[], after: Member[]): string {
  const absentFrom = (others: Member[]) => (member: Member) =>
    !others.some((other) => other.playerId === member.playerId);
  const amHost = (members: Member[]) => members.some((member) => member.isMe && member.isHost);
  return [
    ...after.filter(absentFrom(before)).map((member) => `${member.nickname} joined.`),
    ...before.filter(absentFrom(after)).map((member) => `${member.nickname} left.`),
    ...(!amHost(before) && amHost(after) ? ['You’re now the host.'] : []),
  ].join(' ');
}

/** Says who has come and gone, for a player who cannot see the list change. */
function Announcer({ members }: { members: Member[] }) {
  const [heard, setHeard] = useState({ members, news: '' });
  if (members !== heard.members) {
    // The last news stays put through other changes, so that it is not read out twice.
    setHeard({ members, news: comingsAndGoings(heard.members, members) || heard.news });
  }
  // Always here, so that what appears in it is read out.
  return (
    <p role="status" className="sr-only">
      {heard.news}
    </p>
  );
}

export function PlayerList({ members, onlineIds, teams, onTeam }: PlayerListProps) {
  // Without the player's own id in it, the list has not come yet, or cannot.
  const presenceKnown = members.some(({ isMe, playerId }) => isMe && onlineIds.includes(playerId));

  return (
    <>
      <Announcer members={members} />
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
                {/* Filled when the player is here, hollow when not. Its room is kept until that is
                    known, so that the names and what is under them stay in line. */}
                <span
                  aria-hidden="true"
                  data-testid="presence"
                  title={presenceKnown ? (online ? 'online' : 'away') : undefined}
                  className={cx(
                    'size-3 shrink-0 rounded-full border-2',
                    !presenceKnown && 'border-transparent',
                    presenceKnown && (online ? 'border-selected bg-selected' : 'border-ink-muted'),
                  )}
                />
                {presenceKnown && <span className="sr-only">{online ? 'online' : 'away'}</span>}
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
    </>
  );
}
