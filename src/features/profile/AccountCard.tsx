import { useEffect, useRef, useState } from 'react';
import type { Profile } from '../../lib/onlineTypes';
import { useAccount, type AccountOutcome } from '../../online/account';
import { AccountError } from '../../online/accountApi';
import { Alert, Button, Card } from '../../ui';

const NOT_SET_UP = 'Saving progress with Google isn’t switched on for this site yet.';

/** What to say on the way back from Google. */
const NEWS: Record<AccountOutcome, (nickname: string) => string> = {
  linked: () => 'That worked: you can now open this account with Google on any device.',
  switched: (nickname) => `You’re now playing as ${nickname}.`,
  taken: () =>
    'That Google account already has its own progress here. You can switch to it. ' +
    'This browser’s guest progress stays behind and isn’t merged.',
  cancelled: () => 'Google sign-in was cancelled. Your progress is still here.',
  not_set_up: () => NOT_SET_UP,
  failed: () =>
    'Google sign-in didn’t work this time. Your progress is still here, so you can try again.',
};

const leavingProblem = (reason: unknown) =>
  reason instanceof AccountError && reason.outcome === 'not_set_up'
    ? NOT_SET_UP
    : 'Google sign-in didn’t open. Check your connection and try again.';

const signOutProblem = () => 'You’re still signed in. Check your connection and try again.';

type Action = 'keep' | 'switch' | 'sign-out';

/**
 * Where the player's own progress is kept: in this browser for a guest, who can keep it with
 * Google where the site has that set up.
 */
export function AccountCard({
  isGuest,
  nickname,
}: {
  isGuest: Profile['isGuest']; // undefined from a server that knows nothing of Google
  nickname: string;
}) {
  const account = useAccount();
  const [ready, setReady] = useState(false);
  const [news, setNews] = useState<AccountOutcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Set until the page is gone. Each of the actions ends by leaving it.
  const [leaving, setLeaving] = useState<Action | null>(null);
  const newsRef = useRef<HTMLDivElement>(null);
  const guestRef = useRef<HTMLParagraphElement>(null);

  const mayKeep = isGuest === true;
  useEffect(() => {
    if (mayKeep) account?.googleReady().then(setReady);
  }, [account, mayKeep]);

  useEffect(() => {
    account?.takeOutcome().then((outcome) => {
      if (outcome) setNews(outcome);
    });
  }, [account]);
  useEffect(() => {
    if (news) newsRef.current?.focus();
  }, [news]);

  // The browser's Back may bring this page back just as it was left.
  useEffect(() => {
    const comeBack = () => setLeaving(null);
    window.addEventListener('pageshow', comeBack);
    return () => window.removeEventListener('pageshow', comeBack);
  }, []);

  function act(action: Action, leave: () => Promise<void>, explain: (reason: unknown) => string) {
    if (leaving) return;
    setLeaving(action);
    setProblem(null);
    leave().catch((reason: unknown) => {
      setLeaving(null);
      setProblem(explain(reason));
    });
  }

  function stay() {
    guestRef.current?.focus(); // the button pressed is about to go
    setNews(null);
    setProblem(null);
  }

  const kept = isGuest === false;
  // The server links the account before the player is back, so losing the way back undoes nothing.
  const told = kept && (news === 'failed' || news === 'taken') ? 'linked' : news;
  const taken = news === 'taken' && !kept;
  const offered = ready && mayKeep && !taken;

  return (
    <Card data-testid="account-card" className="max-w-xl">
      {kept ? (
        <p>Your progress is kept with Google.</p>
      ) : (
        <p ref={guestRef} tabIndex={-1} className="rounded-sm">
          You’re playing as a guest, so your progress lives in this browser. Clearing its data
          starts you afresh.
        </p>
      )}

      {/* Always here, so that a screen reader hears what is put in it. */}
      <div ref={newsRef} role="status" tabIndex={-1} className="mt-3 rounded-sm font-bold empty:mt-0">
        {told && NEWS[told](nickname)}
      </div>

      {account && offered && (
        <>
          <p className="mt-3 text-ink-muted">
            Keep it with Google, and the same button finds your account again on another device.
          </p>
          <Button
            data-testid="account-keep"
            className="mt-4"
            busy={leaving === 'keep'}
            onClick={() => act('keep', account.keepProgress, leavingProblem)}
          >
            Keep my progress with Google
          </Button>
        </>
      )}

      {account && taken && (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            data-testid="account-switch"
            busy={leaving === 'switch'}
            onClick={() => act('switch', account.switchAccount, leavingProblem)}
          >
            Switch to that account
          </Button>
          <Button variant="secondary" onClick={stay}>
            Stay here
          </Button>
        </div>
      )}

      {account && kept && (
        <>
          <p id="sign-out-note" className="mt-3 text-ink-muted">
            Signing out loses nothing: the same Google account opens your progress again. It signs
            out this browser only, which then starts as a new guest.
          </p>
          <Button
            variant="secondary"
            data-testid="account-sign-out"
            aria-describedby="sign-out-note"
            className="mt-4"
            busy={leaving === 'sign-out'}
            onClick={() => act('sign-out', account.signOut, signOutProblem)}
          >
            Sign out
          </Button>
        </>
      )}

      {problem && <Alert className="mt-4">{problem}</Alert>}
    </Card>
  );
}
