import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import type { Inbox } from '../lib/onlineTypes';
import { useParty } from '../party/context';
import { useOnline } from './OnlineProvider';

type InboxValue = {
  /** Null until it is fetched, and for a player who does not listen. */
  inbox: Inbox | null;
  /** Fetches the profile again, and the inbox if the player listens. */
  refresh(): void;
  dismiss(code: string): void;
};

// What there is outside the site's layout: nothing to show and nothing to do.
const InboxContext = createContext<InboxValue>({
  inbox: null,
  refresh: () => {},
  dismiss: () => {},
});

/** Listens on the player's own topic for as long as it is shown. */
function Listener({ onNews }: { onNews: () => void }) {
  const party = useParty();
  const news = useEffectEvent(onNews);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') news();
    };
    news();
    const stop = party.subscribePlayer({
      onInbox: () => news(),
      // Also what was sent while the channel was down.
      onStatus: (connected) => {
        if (connected) news();
      },
    });
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [party]);

  return null;
}

/**
 * Keeps up with invitations and friend requests while a page with the site's header is open. Only
 * a player with a friend opens a channel, as the server has few to give. One with none hears of a
 * request from their profile, at the next page they open. A profile without the count of friends
 * is from a server that has none of this, and nothing is asked of it.
 */
export function InboxProvider({ children }: { children: ReactNode }) {
  const online = useOnline();
  const { refreshProfile } = online;
  const api = online.status === 'online' ? online.api : null;
  const friends = online.status === 'online' ? online.profile.friends : undefined;
  const listening = (friends ?? 0) > 0;
  const [held, setHeld] = useState<Inbox | null>(null);
  // Counts what has been asked, so that a late answer is dropped.
  const latest = useRef(0);

  const ask = useCallback((call: Promise<Inbox>) => {
    const request = ++latest.current;
    call.then(
      (inbox) => {
        if (request === latest.current) setHeld(inbox);
      },
      () => {}, // what is held will do until the next news
    );
  }, []);

  const look = useCallback(() => {
    if (api && listening) ask(api.getInbox());
  }, [api, listening, ask]);

  const refresh = useCallback(() => {
    refreshProfile();
    look();
  }, [refreshProfile, look]);

  const dismiss = useCallback(
    (code: string) => {
      if (!api) return;
      setHeld(
        (inbox) =>
          inbox && { ...inbox, invites: inbox.invites.filter((invite) => invite.code !== code) },
      );
      ask(api.dismissInvite(code));
    },
    [api, ask],
  );

  const { key } = useLocation();
  const onNewPage = useEffectEvent(() => {
    if (friends === 0) refreshProfile();
  });
  useEffect(() => onNewPage(), [key]);

  const value = useMemo(
    () => ({ inbox: listening ? held : null, refresh, dismiss }),
    [listening, held, refresh, dismiss],
  );

  return (
    <InboxContext value={value}>
      {listening && <Listener onNews={look} />}
      {children}
    </InboxContext>
  );
}

export function useInbox(): InboxValue {
  return useContext(InboxContext);
}
