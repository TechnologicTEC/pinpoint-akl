import { useId, useState } from 'react';
import type { PartyState } from '../../lib/partyTypes';
import type { GameErrorCode } from '../../lib/types';
import { LeaveButton } from '../../party/LeaveButton';
import type { useLobby } from '../../party/useLobby';
import { Alert, Button, Card, CopyLinkField } from '../../ui';
import { InviteFriends } from './InviteFriends';
import { LobbySettings } from './LobbySettings';
import { actionErrorText, NO_LIVE_UPDATES, SERVER_LOST, startBlocker } from './modeText';
import { PlayerList } from './PlayerList';
import { WaitingForHost } from './WaitingForHost';

type LobbyViewProps = {
  state: PartyState;
  /** Who has the lobby open. */
  onlineIds: string[];
  /** Whether the lobby's channel is up. */
  connected: boolean;
  /** It is not up, though it has been tried. */
  channelFailed: boolean;
  /** The server does not answer. */
  unreachable: boolean;
  busy: boolean;
  actionError: GameErrorCode | null;
  actions: Pick<
    ReturnType<typeof useLobby>['actions'],
    'setReady' | 'setTeam' | 'update' | 'start' | 'claimHost' | 'leave'
  >;
};

/** The code to read out and the link to send. */
function Invitation({ code }: { code: string }) {
  // On whichever copy of the site the player is using.
  const link = `${window.location.href.split('#')[0]}#/party/${code}`;

  return (
    <Card as="section">
      <h2 className="text-base text-ink-muted">Party code</h2>
      <p className="mt-1 text-5xl font-extrabold tracking-[0.15em] break-all tabular-nums sm:text-6xl">
        {code}
      </p>
      <CopyLinkField label="Invite link" link={link} buttonText="Copy invite link" />
    </Card>
  );
}

/** A box that is ticked when pressed, so that the toggle does not rest on colour. */
function Tick({ ticked }: { ticked: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-5 shrink-0">
      <rect x="2" y="2" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="2" />
      {ticked && (
        <path
          d="M5.5 10.5l3 3 6-7"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function notReadyNote(unready: number, mayStart: boolean): string {
  if (unready === 0) return '';
  const note = unready === 1 ? '1 player isn’t' : `${unready} players aren’t`;
  return `${note} ready yet.${mayStart ? ' You can start anyway.' : ''}`;
}

/** A party between matches: who is here, what will be played and the way to begin. */
export function LobbyView({
  state,
  onlineIds,
  connected,
  channelFailed,
  unreachable,
  busy,
  actionError,
  actions,
}: LobbyViewProps) {
  const { lobby, members } = state;
  const me = members.find((member) => member.isMe);
  const host = members.find((member) => member.isHost);
  const isHost = me?.isHost ?? false;
  const blocker = startBlocker(state);
  const blockerId = useId();
  const unready = members.filter((member) => !member.ready).length;

  // A channel that has not come up yet has not been lost.
  const [wasConnected, setWasConnected] = useState(connected);
  if (connected && !wasConnected) setWasConnected(true);

  let trouble: string | null = null;
  if (unreachable) trouble = SERVER_LOST;
  else if (!connected && wasConnected) trouble = 'Reconnecting…';
  else if (channelFailed) trouble = NO_LIVE_UPDATES;
  const hostName = host?.nickname ?? 'the host';

  // Start is busy from its press until the server has answered. Other work leaves it be.
  const [starting, setStarting] = useState(false);
  if (starting && !busy) setStarting(false);
  const start = () => {
    // While something else is under way the press is ignored, and should not look taken.
    if (!busy) setStarting(true);
    actions.start();
  };

  return (
    <>
      <p role="status" className="mb-4 font-bold empty:mb-0">
        {trouble}
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Invitation code={lobby.code} />

          <Card as="section">
            <h2>Players</h2>
            <PlayerList
              members={members}
              onlineIds={onlineIds}
              teams={lobby.mode === 'team_duel'}
              onTeam={actions.setTeam}
            />
            {me && (
              <Button
                variant="secondary"
                data-testid="lobby-ready"
                className="mt-4 w-full aria-pressed:border-selected aria-pressed:bg-surface-selected sm:w-48"
                aria-pressed={me.ready}
                onClick={() => actions.setReady(!me.ready)}
              >
                <Tick ticked={me.ready} />
                Ready
              </Button>
            )}
            <p role="status" className="mt-3 text-sm text-ink-muted empty:mt-0">
              {notReadyNote(unready, isHost && blocker === null)}
            </p>
          </Card>

          <InviteFriends ranked={lobby.ranked} members={members} />
        </div>

        <Card as="section">
          <h2>Settings</h2>
          <LobbySettings lobby={lobby} isHost={isHost} busy={busy} onChange={actions.update} />
          {isHost ? (
            <>
              <Button
                size="lg"
                data-testid="lobby-start"
                className="mt-6 w-full"
                busy={starting}
                // A disabled button loses the focus, so not while it is busy.
                disabled={!starting && blocker !== null}
                // While anything is under way, a press is ignored.
                aria-disabled={busy || undefined}
                aria-describedby={blocker ? blockerId : undefined}
                onClick={start}
              >
                Start
              </Button>
              <p id={blockerId} role="status" className="mt-2 text-sm text-ink-muted empty:mt-0">
                {blocker}
              </p>
            </>
          ) : (
            <div className="mt-6">
              <WaitingForHost
                hostName={hostName}
                hostAway={lobby.hostAway}
                onClaim={actions.claimHost}
              >
                {`Waiting for ${hostName} to start`}
              </WaitingForHost>
            </div>
          )}
          {actionError && <Alert className="mt-4">{actionErrorText(actionError)}</Alert>}
        </Card>
      </div>

      <div className="mt-6">
        <LeaveButton leave={actions.leave} />
      </div>
    </>
  );
}
