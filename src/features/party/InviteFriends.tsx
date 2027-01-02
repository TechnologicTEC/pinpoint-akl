import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Friends, OnlineApi } from '../../lib/onlineTypes';
import type { Member } from '../../lib/partyTypes';
import { GameError, type GameErrorCode } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { Alert, Button, Card } from '../../ui';
import { actionErrorText } from './modeText';

// The server takes one invitation to the same friend in this time.
const AGAIN_MS = 30_000;

const REFUSALS: Partial<Record<GameErrorCode | 'unexpected', string>> = {
  not_in_lobby: 'You’re no longer in that party.',
  unknown_player: 'They’re no longer on your friends list.',
};

type FriendList = Friends['friends'];

/** The friends who could be in the party and are not, each to be invited. */
function Invitations({ api, members }: { api: OnlineApi; members: Member[] }) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<{ attempt: number; friends: FriendList | null } | null>(
    null,
  );
  const [sent, setSent] = useState<Record<string, 'sending' | 'invited'>>({});
  const [news, setNews] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [timers] = useState(() => new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => () => timers.forEach(clearTimeout), [timers]);

  useEffect(() => {
    let current = true;
    api.getFriends().then(
      ({ friends }) => {
        if (current) setOutcome({ attempt, friends });
      },
      () => {
        if (current) setOutcome({ attempt, friends: null });
      },
    );
    return () => {
      current = false;
    };
  }, [api, attempt]);

  const forget = (playerId: string) =>
    setSent((now) => {
      const rest = { ...now };
      delete rest[playerId];
      return rest;
    });

  function invite({ playerId, nickname }: FriendList[number]) {
    if (sent[playerId]) return;
    setSent((now) => ({ ...now, [playerId]: 'sending' }));
    setRefusal(null);
    setNews('');
    api.friendInvite(playerId).then(
      () => {
        setSent((now) => ({ ...now, [playerId]: 'invited' }));
        setNews(`Invited ${nickname}.`);
        timers.add(setTimeout(() => forget(playerId), AGAIN_MS));
      },
      (error: unknown) => {
        forget(playerId);
        const code = error instanceof GameError ? error.code : 'unexpected';
        setRefusal(REFUSALS[code] ?? actionErrorText(code));
      },
    );
  }

  function list() {
    // An outcome left over from an earlier attempt means this one is still loading.
    if (outcome?.attempt !== attempt) {
      return <p className="mt-2 text-ink-muted">Loading your friends…</p>;
    }
    const { friends } = outcome;
    if (!friends) {
      return (
        <Alert className="mt-3">
          <p>Your friends didn’t load.</p>
          <Button variant="secondary" className="mt-3" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </Button>
        </Alert>
      );
    }
    if (friends.length === 0) {
      return (
        <>
          <p className="mt-2 text-ink-muted">You haven’t added any friends yet.</p>
          <Link to="/friends" className="inline-flex min-h-11 items-center rounded-sm font-bold">
            Add friends
          </Link>
        </>
      );
    }
    const away = friends.filter(
      (friend) => !members.some((member) => member.playerId === friend.playerId),
    );
    if (away.length === 0) {
      return <p className="mt-2 text-ink-muted">Your friends are all here.</p>;
    }
    return (
      // A long list scrolls in place, with room at its sides for the focus ring.
      <ul role="list" className="-mx-2 mt-2 max-h-80 divide-y divide-line overflow-y-auto px-2">
        {away.map((friend) => {
          const state = sent[friend.playerId];
          return (
            <li key={friend.playerId} className="flex items-center justify-between gap-4 py-2">
              <span className="min-w-0 font-extrabold break-all">{friend.nickname}</span>
              <Button
                variant="secondary"
                data-testid="invite-friend"
                className="min-w-28 shrink-0 aria-disabled:cursor-default aria-disabled:border-selected"
                busy={state === 'sending'}
                aria-disabled={state ? true : undefined}
                onClick={() => invite(friend)}
              >
                {state === 'invited' ? 'Invited' : 'Invite'}{' '}
                <span className="sr-only">{friend.nickname}</span>
              </Button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Card as="section">
      <h2>Invite friends</h2>
      {list()}
      <p role="status" className="sr-only">
        {news}
      </p>
      {refusal && <Alert className="mt-3">{refusal}</Alert>}
    </Card>
  );
}

/**
 * In a party's lobby. A ranked lobby is for its two players alone, and a profile without the
 * count of friends is from a server that has none.
 */
export function InviteFriends({ ranked, members }: { ranked?: boolean; members: Member[] }) {
  const online = useOnline();
  if (ranked || online.status !== 'online' || typeof online.profile.friends !== 'number') {
    return null;
  }
  return <Invitations api={online.api} members={members} />;
}
