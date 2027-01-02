import { useState, type FormEvent } from 'react';
import type { Friends, OnlineApi } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { Alert, Button } from '../../ui';
import { actionErrorText } from '../party/modeText';

/** What `rate_limited` means for a friend request. */
export const TOO_MANY_REQUESTS = 'You’ve sent 20 requests in the last 24 hours. Try again later.';

const UNKNOWN_NAME = 'No player has that name. Check the spelling, macrons included.';

const sameName = (a: string, b: string) =>
  a.toLocaleLowerCase('en-NZ') === b.toLocaleLowerCase('en-NZ');

/** Why nothing was sent. `wrong`: it is the name that will not do. */
type Refusal = { text: string; wrong: boolean };

function refusal(error: unknown): Refusal {
  const code = error instanceof GameError ? error.code : 'unexpected';
  if (code === 'unknown_player') return { text: UNKNOWN_NAME, wrong: true };
  if (code === 'rate_limited') return { text: TOO_MANY_REQUESTS, wrong: false };
  return { text: actionErrorText(code), wrong: false };
}

/** Asks a player to be friends, by their nickname. */
export function AddFriend({
  api,
  ownNickname,
  onSent,
}: {
  api: Pick<OnlineApi, 'friendRequest'>;
  ownNickname: string;
  onSent: (friends: Friends) => void;
}) {
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [news, setNews] = useState('');
  const [error, setError] = useState<Refusal | null>(null);

  const send = (event: FormEvent) => {
    event.preventDefault();
    const nickname = name.trim();
    if (sending || !nickname) return;
    setNews('');
    // The server answers the caller's own name as it does a name nobody has.
    if (sameName(nickname, ownNickname)) {
      setError({ text: 'That’s you.', wrong: true });
      return;
    }
    setError(null);
    setSending(true);
    api.friendRequest(nickname).then(
      (friends) => {
        setSending(false);
        setName('');
        // They are friends at once where the other player had asked already.
        const friend = friends.friends.find((other) => sameName(other.nickname, nickname));
        setNews(
          friend ? `You and ${friend.nickname} are now friends.` : `Request sent to ${nickname}.`,
        );
        onSent(friends);
      },
      (reason: unknown) => {
        setSending(false);
        setError(refusal(reason));
      },
    );
  };

  return (
    <form onSubmit={send}>
      <label htmlFor="friend-name" className="block font-extrabold">
        Add a friend by nickname
      </label>
      <div className="mt-2 flex flex-wrap gap-3">
        <input
          id="friend-name"
          data-testid="friend-name"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={name}
          aria-invalid={error?.wrong ?? false}
          aria-describedby={error ? 'friend-name-error' : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          className="min-h-11 min-w-0 flex-1 basis-48 rounded-control border border-line-strong bg-sunken px-3 text-base text-ink aria-invalid:border-danger"
        />
        <Button type="submit" data-testid="friend-send" busy={sending}>
          Send request
        </Button>
      </div>
      {error && (
        <Alert className="mt-3">
          <p id="friend-name-error">{error.text}</p>
        </Alert>
      )}
      {/* Always here, so that a screen reader hears what is put in it. */}
      <p role="status" className="mt-2 text-sm wrap-break-word text-selected empty:mt-0">
        {news}
      </p>
    </form>
  );
}
