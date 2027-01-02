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
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import type { ServerLink } from './serverLink';

export type OnlineState =
  | { status: 'off' } // no server configured
  | { status: 'connecting' }
  | { status: 'online'; api: OnlineApi; profile: Profile }
  // Configured but unreachable. `retrying` while it connects again.
  | { status: 'offline'; retrying: boolean };

type Online = OnlineState & {
  /** Connects again, and stays offline until that works. */
  retry(): void;
  /** Takes a profile the server has just answered with. */
  setProfile(profile: Profile): void;
  /** Fetches the profile again, and stays online whatever the answer. */
  refreshProfile(): void;
};

type Connection =
  | { status: 'connecting' }
  | { status: 'online'; profile: Profile }
  | { status: 'offline'; retrying: boolean };

const OnlineContext = createContext<Online | null>(null);

/**
 * Finds out whether the server can be reached, by asking it who the player is. After that it hears
 * through `link` when another call finds the server lost, or answering again, and through
 * `watchNewPlayer` when the server has rejected the player's session and made them a new guest.
 */
export function OnlineProvider({
  api,
  link,
  watchNewPlayer,
  children,
}: {
  api: OnlineApi | null;
  link?: ServerLink;
  watchNewPlayer?: (listener: () => void) => () => void;
  children: ReactNode;
}) {
  const [connection, setConnection] = useState<Connection>({ status: 'connecting' });
  const [attempt, setAttempt] = useState(0);
  // Counts everything that sets out to change the profile, so that a late answer is dropped.
  const latest = useRef(0);

  useEffect(() => {
    if (!api) return;
    const request = ++latest.current;
    api.getProfile().then(
      (profile) => {
        if (request === latest.current) setConnection({ status: 'online', profile });
      },
      () => {
        if (request !== latest.current) return;
        setConnection({ status: 'offline', retrying: false });
        link?.report(false);
      },
    );
  }, [api, link, attempt]);

  const retry = useCallback(() => {
    setConnection({ status: 'offline', retrying: true });
    setAttempt((count) => count + 1);
  }, []);

  const hear = useEffectEvent((answering: boolean) => {
    if (!answering && connection.status === 'online') {
      setConnection({ status: 'offline', retrying: false });
    }
    if (answering && connection.status === 'offline' && !connection.retrying) retry();
  });
  useEffect(() => link?.subscribe((answering) => hear(answering)), [link]);

  const setProfile = useCallback((profile: Profile) => {
    latest.current += 1;
    setConnection({ status: 'online', profile });
  }, []);

  const online = connection.status === 'online';
  const refreshProfile = useCallback(() => {
    if (!api || !online) return;
    const request = ++latest.current;
    api.getProfile().then(
      (profile) => {
        if (request === latest.current) setConnection({ status: 'online', profile });
      },
      () => {}, // the profile it has will do
    );
  }, [api, online]);
  useEffect(() => watchNewPlayer?.(refreshProfile), [watchNewPlayer, refreshProfile]);

  const value = useMemo<Online>(() => {
    const actions = { retry, setProfile, refreshProfile };
    if (!api) return { status: 'off', ...actions };
    if (connection.status === 'online') return { ...connection, api, ...actions };
    return { ...connection, ...actions };
  }, [api, connection, retry, setProfile, refreshProfile]);

  return <OnlineContext value={value}>{children}</OnlineContext>;
}

export function useOnline(): Online {
  const online = useContext(OnlineContext);
  if (!online) throw new Error('useOnline must be used inside an OnlineProvider');
  return online;
}
