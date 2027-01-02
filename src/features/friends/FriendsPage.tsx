import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import type { Division, Friends, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameErrorCode } from '../../lib/types';
import { useInbox } from '../../online/InboxProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, Card } from '../../ui';
import { actionErrorText } from '../party/modeText';
import { AddFriend } from './AddFriend';

const DIVISIONS: Record<Division, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
};

const codeOf = (error: unknown): GameErrorCode | 'unexpected' =>
  error instanceof GameError ? error.code : 'unexpected';

type List = 'requests' | 'friends' | 'sent';

/** One of the three lists, under a heading that can be given the focus. */
function Section({
  title,
  headingRef,
  empty,
  refusal,
  children,
}: {
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  /** What to say, and what to do, when there is nobody in it. */
  empty: string | null;
  /** Why the server would not do what was last asked of this list. */
  refusal: string | null;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <Card as="section" aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="rounded-sm">
        {title}
      </h2>
      {empty ? (
        <p className="mt-2 text-ink-muted">{empty}</p>
      ) : (
        <ul role="list" className="mt-2 divide-y divide-line">
          {children}
        </ul>
      )}
      {refusal && <Alert className="mt-3">{refusal}</Alert>}
    </Card>
  );
}

/** A player in a list: who they are, and what can be done about them. */
function Row({
  playerId,
  nickname,
  detail,
  children,
}: {
  playerId: string;
  nickname: string;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-40">
        <Link
          to={`/profile/${playerId}`}
          className="inline-flex min-h-11 max-w-full items-center rounded-sm font-extrabold break-all"
        >
          {nickname}
        </Link>
        {detail && <p className="text-sm text-ink-muted">{detail}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </li>
  );
}

/** "Remove", which asks before it does. */
function Remove({
  nickname,
  busy,
  onRemove,
}: {
  nickname: string;
  busy: boolean;
  onRemove: () => void;
}) {
  const [asking, setAsking] = useState(false);
  // Set once they have been kept, for the focus to come back.
  const [kept, setKept] = useState(false);
  const questionId = useId();
  const keep = () => {
    setKept(true);
    setAsking(false);
  };

  if (!asking) {
    return (
      <Button variant="secondary" autoFocus={kept} onClick={() => setAsking(true)}>
        Remove <span className="sr-only">{nickname}</span>
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="flex flex-wrap items-center gap-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape') keep();
        // The Enter that asked may still be down. It must not answer as well.
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
    >
      <p id={questionId} className="basis-full font-bold wrap-break-word">
        Remove {nickname} from your friends?
      </p>
      <Button busy={busy} onClick={onRemove}>
        Remove
      </Button>
      <Button variant="secondary" autoFocus onClick={keep}>
        Keep
      </Button>
    </div>
  );
}

function Lists({ api, profile }: { api: OnlineApi; profile: Profile }) {
  const { inbox, refresh } = useInbox();
  const waiting = inbox?.requests ?? profile.friendRequests;
  const [attempt, setAttempt] = useState(0);
  const [friends, setFriends] = useState<Friends | null>(null);
  const [failure, setFailure] = useState<GameErrorCode | 'unexpected' | null>(null);
  const [refusal, setRefusal] = useState<{ list: List; words: string } | null>(null);
  const [pending, setPending] = useState<string | null>(null); // the player being seen to
  const [news, setNews] = useState('');
  // Counts what sets out to change the lists, so that a late answer is dropped.
  const latest = useRef(0);
  const requestsHeading = useRef<HTMLHeadingElement>(null);
  const friendsHeading = useRef<HTMLHeadingElement>(null);
  const sentHeading = useRef<HTMLHeadingElement>(null);
  const headings = { requests: requestsHeading, friends: friendsHeading, sent: sentHeading };

  // Fetched again when the number waiting changes, as the header's count then has.
  useEffect(() => {
    const request = ++latest.current;
    api.getFriends().then(
      (answer) => {
        if (request !== latest.current) return;
        setFriends(answer);
        setFailure(null);
      },
      (error: unknown) => {
        if (request === latest.current) setFailure(codeOf(error));
      },
    );
  }, [api, attempt, waiting]);

  function take(answer: Friends) {
    latest.current += 1;
    setFriends(answer);
    refresh(); // the counts
  }

  /** Does one thing at a time. The row that is acted on goes, so the focus goes to its list. */
  function act(list: List, playerId: string, ask: () => Promise<Friends>, done: string) {
    if (pending) return;
    setPending(playerId);
    setRefusal(null);
    setNews('');
    ask().then(
      (answer) => {
        setPending(null);
        take(answer);
        setNews(done);
        headings[list].current?.focus();
      },
      (error: unknown) => {
        setPending(null);
        const code = codeOf(error);
        const gone = code === 'unknown_player';
        setRefusal({
          list,
          words: gone ? 'That request is no longer waiting.' : actionErrorText(code),
        });
        if (gone) headings[list].current?.focus();
        setAttempt((count) => count + 1); // the lists may not be as shown
      },
    );
  }

  const refusalFor = (list: List) => (refusal?.list === list ? refusal.words : null);

  if (!friends) {
    if (!failure) {
      return (
        <p role="status" className="text-ink-muted">
          Loading your friends…
        </p>
      );
    }
    return (
      <Alert>
        <p>{actionErrorText(failure)}</p>
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => {
            setFailure(null);
            setAttempt(attempt + 1);
          }}
        >
          Try again
        </Button>
      </Alert>
    );
  }

  const answerTo = (playerId: string, nickname: string, accept: boolean) =>
    act(
      'requests',
      playerId,
      () => api.friendAnswer(playerId, accept),
      accept ? `You and ${nickname} are now friends.` : `${nickname}’s request declined.`,
    );
  const remove = (list: List, playerId: string, done: string) =>
    act(list, playerId, () => api.friendRemove(playerId), done);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <AddFriend api={api} ownNickname={profile.nickname} onSent={take} />
      </Card>

      {/* Out of the flow, so it leaves no gap. */}
      <p role="status" className="sr-only">
        {news}
      </p>

      <Section
        title="Requests to you"
        headingRef={requestsHeading}
        refusal={refusalFor('requests')}
        empty={
          friends.incoming.length === 0
            ? 'Nothing waiting. Requests from other players show up here.'
            : null
        }
      >
        {friends.incoming.map(({ playerId, nickname, level }) => (
          <Row key={playerId} playerId={playerId} nickname={nickname} detail={`Level ${level}`}>
            <Button busy={pending === playerId} onClick={() => answerTo(playerId, nickname, true)}>
              Accept <span className="sr-only">{nickname}</span>
            </Button>
            <Button variant="secondary" onClick={() => answerTo(playerId, nickname, false)}>
              Decline <span className="sr-only">{nickname}</span>
            </Button>
          </Row>
        ))}
      </Section>

      <Section
        title="Your friends"
        headingRef={friendsHeading}
        refusal={refusalFor('friends')}
        empty={
          friends.friends.length === 0 ? 'No friends yet. Add one by their nickname above.' : null
        }
      >
        {friends.friends.map(({ playerId, nickname, level, division }) => (
          <Row
            key={playerId}
            playerId={playerId}
            nickname={nickname}
            detail={`Level ${level}, ${DIVISIONS[division]} division`}
          >
            <Remove
              nickname={nickname}
              busy={pending === playerId}
              onRemove={() => remove('friends', playerId, `${nickname} removed.`)}
            />
          </Row>
        ))}
      </Section>

      <Section
        title="Sent requests"
        headingRef={sentHeading}
        refusal={refusalFor('sent')}
        empty={
          friends.outgoing.length === 0
            ? 'Nothing waiting for an answer. Add someone by their nickname above.'
            : null
        }
      >
        {friends.outgoing.map(({ playerId, nickname }) => (
          <Row key={playerId} playerId={playerId} nickname={nickname}>
            <Button
              variant="secondary"
              busy={pending === playerId}
              onClick={() => remove('sent', playerId, `Request to ${nickname} taken back.`)}
            >
              Take back <span className="sr-only">the request to {nickname}</span>
            </Button>
          </Row>
        ))}
      </Section>
    </div>
  );
}

export function FriendsPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Friends</h1>
      <div className="mt-8 max-w-2xl">
        <RequireOnline>{(api, profile) => <Lists api={api} profile={profile} />}</RequireOnline>
      </div>
    </div>
  );
}
