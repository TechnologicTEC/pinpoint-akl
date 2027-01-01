import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type { GameErrorCode } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { MatchScreen } from '../../party/MatchScreen';
import { useLobby } from '../../party/useLobby';
import { Alert, Button, Wordmark } from '../../ui';
import { LobbyView } from './LobbyView';
import { actionErrorText } from './modeText';

/** The page around the lobby. It is outside the site's layout, so it has a header of its own. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="shell flex h-16 shrink-0 items-center">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center rounded-sm text-xl whitespace-nowrap text-ink no-underline"
        >
          <Wordmark />
        </Link>
      </header>
      <main className="shell flex-1 pt-8 pb-16">
        <h1>Party</h1>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}

/** Refusals that asking again will not change. */
const REFUSALS: Partial<Record<GameErrorCode | 'unexpected', string>> = {
  unknown_lobby: 'No party has that code. Check it with whoever invited you.',
  lobby_full: 'That party is full.',
};

function JoinFailure({
  code,
  onRetry,
}: {
  code: GameErrorCode | 'unexpected';
  onRetry: () => void;
}) {
  const refusal = REFUSALS[code];
  // Where another tab has taken the player to another party, say.
  const gone = code === 'not_in_lobby' ? 'You’re no longer in that party.' : undefined;

  return (
    <Alert className="max-w-xl">
      <p>{refusal ?? gone ?? actionErrorText(code)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-7 gap-y-3">
        {!refusal && (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
        <Link to="/party" className="inline-flex min-h-11 items-center font-bold">
          Start or join a party
        </Link>
      </div>
    </Alert>
  );
}

/** Joins the party and shows its lobby, or its match once there is one. */
function Party({ code, onRetry }: { code: string; onRetry: () => void }) {
  const { view, busy, actionError, actions } = useLobby(code);

  if (view.status === 'ready') {
    const { lobby, match } = view.state;
    if (match !== null || lobby.status !== 'open') return <MatchScreen />;
  }

  return (
    <Frame>
      {view.status === 'joining' && (
        <p role="status" className="text-ink-muted">
          Joining the party…
        </p>
      )}
      {view.status === 'failed' && <JoinFailure code={view.code} onRetry={onRetry} />}
      {view.status === 'ready' && (
        <LobbyView
          state={view.state}
          onlineIds={view.onlineIds}
          connected={view.connected}
          busy={busy}
          actionError={actionError}
          actions={actions}
        />
      )}
    </Frame>
  );
}

export function PartyPage() {
  const { code = '' } = useParams();
  const { status } = useOnline();
  const [attempt, setAttempt] = useState(0);
  // Once the server has been reached the lobby stays: it looks after a lost connection itself.
  const [reached, setReached] = useState(false);
  if (!reached && status === 'online') setReached(true);

  if (!reached) {
    return (
      <Frame>
        <RequireOnline>{() => null}</RequireOnline>
      </Frame>
    );
  }
  return <Party key={`${code} ${attempt}`} code={code} onRetry={() => setAttempt((n) => n + 1)} />;
}
