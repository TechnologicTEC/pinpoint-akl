import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { PartyState } from '../../lib/partyTypes';
import type { GameErrorCode } from '../../lib/types';
import type { useLobby } from '../../party/useLobby';
import { Alert, Button, Card } from '../../ui';
import { LobbySettings } from './LobbySettings';
import { actionErrorText, startBlocker } from './modeText';
import { PlayerList } from './PlayerList';

type LobbyViewProps = {
  state: PartyState;
  /** Who has the lobby open. */
  onlineIds: string[];
  /** Whether the lobby's channel is up. */
  connected: boolean;
  busy: boolean;
  actionError: GameErrorCode | null;
  actions: Pick<
    ReturnType<typeof useLobby>['actions'],
    'setReady' | 'setTeam' | 'update' | 'start' | 'leave'
  >;
};

/** The code to read out and the link to send, in a field for browsers that refuse the clipboard. */
function Invitation({ code }: { code: string }) {
  const fieldId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  // On whichever copy of the site the player is using.
  const link = `${window.location.href.split('#')[0]}#/party/${code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Link copied.');
    } catch {
      fieldRef.current?.focus();
      fieldRef.current?.select();
      setMessage('The link is selected. Copy it from the box.');
    }
  }

  return (
    <Card as="section">
      <h2 className="text-base text-ink-muted">Party code</h2>
      <p className="mt-1 text-5xl font-extrabold tracking-[0.15em] break-all tabular-nums sm:text-6xl">
        {code}
      </p>
      <label htmlFor={fieldId} className="mt-4 block font-extrabold">
        Invite link
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          ref={fieldRef}
          id={fieldId}
          readOnly
          value={link}
          className="min-h-11 min-w-0 flex-1 basis-56 rounded-control border border-line-strong bg-sunken px-3 text-ink"
        />
        <Button variant="secondary" onClick={() => void copy()}>
          Copy invite link
        </Button>
      </div>
      {/* Always here, so that what appears in it is read out. */}
      <p role="status" className="mt-1 text-sm text-ink-muted">
        {message}
      </p>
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

function LeaveButton({ leave }: { leave: () => Promise<void> }) {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  // A player who has gone elsewhere while leaving is not brought back.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function go() {
    setLeaving(true);
    await leave();
    if (mounted.current) await navigate('/party');
  }

  return (
    <Button variant="secondary" data-testid="lobby-leave" busy={leaving} onClick={() => void go()}>
      {leaving ? 'Leaving…' : 'Leave party'}
    </Button>
  );
}

/** A party between matches: who is here, what will be played and the way to begin. */
export function LobbyView({
  state,
  onlineIds,
  connected,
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

  return (
    <>
      <p role="status" className="mb-4 font-bold empty:mb-0">
        {wasConnected && !connected && 'Reconnecting…'}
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
                disabled={blocker !== null}
                aria-describedby={blocker ? blockerId : undefined}
                onClick={actions.start}
              >
                Start
              </Button>
              <p id={blockerId} role="status" className="mt-2 text-sm text-ink-muted empty:mt-0">
                {blocker}
              </p>
            </>
          ) : (
            <p className="mt-6 text-lg font-bold">
              Waiting for {host?.nickname ?? 'the host'} to start
            </p>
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
