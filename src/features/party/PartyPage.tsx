import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { pageTitle } from '../../lib/pageTitle';
import type { GameErrorCode } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { useLobby } from '../../party/useLobby';
import { Alert, Button, focusHeading, Wordmark } from '../../ui';
import { LobbyView } from './LobbyView';
import { actionErrorText } from './modeText';

// Only a party needs it, so the rest of the site does not wait for it to download.
const loadMatchScreen = () => import('../../party/MatchScreen');
const MatchScreen = lazy(() =>
  loadMatchScreen().then((module) => ({ default: module.MatchScreen })),
);

/** The page around the lobby. It is outside the site's layout, so it has a header of its own. */
function Frame({
  title = 'Party',
  onBuilt,
  children,
}: {
  title?: string;
  onBuilt: () => void;
  children: ReactNode;
}) {
  useEffect(onBuilt, [onBuilt]);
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
        <h1>{title}</h1>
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

/** Whether the ranked queue has opened the page, for the match it has just found. */
const isFoundMatch = (state: unknown) => (state as { found?: unknown } | null)?.found === true;

/** Joins the party and shows its lobby, or its match once there is one. */
function Party(props: { code: string; onRetry: () => void; onFrameBuilt: () => void }) {
  const { code, onRetry, onFrameBuilt } = props;
  const { view, busy, actionError, reactError, actions } = useLobby(code);
  const found = isFoundMatch(useLocation().state);
  // Fetched on the way into the lobby, to be there when the match starts.
  useEffect(() => {
    loadMatchScreen().catch(() => {}); // it is asked for again when it is needed
  }, []);

  const ready = view.status === 'ready' ? view : null;
  const inMatch =
    ready !== null && (ready.state.match !== null || ready.state.lobby.status !== 'open');

  // The route's own title is for a party. It is back before the next page gives its own.
  const isRanked = ready?.state.lobby.ranked === true;
  useEffect(() => {
    if (!isRanked) return;
    const before = document.title;
    document.title = pageTitle('Ranked duel');
    return () => {
      document.title = before;
    };
  }, [isRanked]);

  // The match screen is made for the first match. After that it stays behind the lobby, with the
  // panorama and the maps in it, which Google would bill again for the next match.
  const [hasPlayed, setHasPlayed] = useState(false);
  if (inMatch && !hasPlayed) setHasPlayed(true);

  return (
    <>
      {!inMatch && (
        <Frame title={found ? 'Ranked duel' : undefined} onBuilt={onFrameBuilt}>
          {view.status === 'joining' && (
            <p role="status" className="text-ink-muted">
              {found ? 'Opponent found. Starting your match…' : 'Joining the party…'}
            </p>
          )}
          {view.status === 'failed' && <JoinFailure code={view.code} onRetry={onRetry} />}
          {ready && (
            <LobbyView
              state={ready.state}
              onlineIds={ready.onlineIds}
              connected={ready.connected}
              channelFailed={ready.channelFailed}
              unreachable={ready.unreachable}
              busy={busy}
              actionError={actionError}
              actions={actions}
            />
          )}
        </Frame>
      )}
      {ready && hasPlayed && (
        <Suspense>
          <MatchScreen
            state={ready.state}
            offsetMs={ready.offsetMs}
            onlineIds={ready.onlineIds}
            reactions={ready.reactions}
            unreachable={ready.unreachable}
            busy={busy}
            actionError={actionError}
            reactError={reactError}
            actions={actions}
            hidden={!inMatch}
          />
        </Suspense>
      )}
    </>
  );
}

export function PartyPage() {
  const { code = '' } = useParams();
  const { status } = useOnline();
  const [attempt, setAttempt] = useState(0);
  // Once the server has been reached the lobby stays: it looks after a lost connection itself.
  const [reached, setReached] = useState(false);
  if (!reached && status === 'online') setReached(true);

  // The focus is on the heading as the page opens. When the frame is built again, after a match or
  // another try, whatever had the focus has gone, and it starts from the heading again.
  const hasFrame = useRef(false);
  const onFrameBuilt = useCallback(() => {
    if (hasFrame.current) focusHeading();
    hasFrame.current = true;
  }, []);

  if (!reached) {
    return (
      <Frame onBuilt={onFrameBuilt}>
        <RequireOnline>{() => null}</RequireOnline>
      </Frame>
    );
  }
  return (
    <Party
      key={`${code} ${attempt}`}
      code={code}
      onRetry={() => setAttempt((count) => count + 1)}
      onFrameBuilt={onFrameBuilt}
    />
  );
}
