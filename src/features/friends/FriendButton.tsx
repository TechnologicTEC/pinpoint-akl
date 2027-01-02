import { useEffect, useRef, useState } from 'react';
import type { Friends, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { useInbox } from '../../online/InboxProvider';
import { useOnline } from '../../online/OnlineProvider';
import { Alert, Button } from '../../ui';
import { actionErrorText } from '../party/modeText';
import { TOO_MANY_REQUESTS } from './AddFriend';

type FriendButtonProps = {
  player: { id: string; nickname: string };
  friendship: Profile['friendship'];
};

const ACTIONS = {
  none: { testId: 'friend-add', label: 'Add friend' },
  asked_me: { testId: 'friend-accept', label: 'Accept friend request' },
};

function Friendship({ player, friendship }: FriendButtonProps) {
  const online = useOnline();
  const { refresh } = useInbox();
  // What a press here has made of it since the page was drawn.
  const [made, setMade] = useState<'friend' | 'asked' | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const now = made ?? friendship;

  // The words take the place of the button, and of the focus that was on it.
  useEffect(() => {
    if (made && document.activeElement === document.body) words.current?.focus();
  }, [made]);

  if (!now) return null;
  const action = now === 'none' || now === 'asked_me' ? ACTIONS[now] : null;

  function press(api: OnlineApi) {
    if (sending) return;
    setSending(true);
    setError(null);
    const answer: Promise<Friends> =
      now === 'asked_me' ? api.friendAnswer(player.id, true) : api.friendRequest(player.nickname);
    answer.then(
      ({ friends }) => {
        setSending(false);
        setMade(friends.some((friend) => friend.playerId === player.id) ? 'friend' : 'asked');
        refresh();
      },
      (reason: unknown) => {
        setSending(false);
        const code = reason instanceof GameError ? reason.code : 'unexpected';
        if (code === 'rate_limited') setError(TOO_MANY_REQUESTS);
        // What friend_answer says when there is nothing to answer.
        else if (code === 'unknown_player' && now === 'asked_me') {
          setError('That request is no longer waiting.');
        } else setError(actionErrorText(code));
      },
    );
  }

  return (
    <div>
      {action && online.status === 'online' && (
        <Button
          variant="secondary"
          data-testid={action.testId}
          busy={sending}
          onClick={() => press(online.api)}
        >
          {action.label}
        </Button>
      )}
      <p ref={words} role="status" tabIndex={-1} className="rounded-sm font-bold">
        {now === 'friend' && 'Friends'}
        {now === 'asked' && 'Request sent'}
      </p>
      {error && <Alert className="mt-3">{error}</Alert>}
    </div>
  );
}

/** Where the caller stands with another player, and the next step where there is one. */
export function FriendButton(props: FriendButtonProps) {
  // The key starts it again for each player.
  return <Friendship key={props.player.id} {...props} />;
}
