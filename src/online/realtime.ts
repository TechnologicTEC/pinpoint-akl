import type { PartyApi, ReactionKind } from '../lib/partyTypes';

/** The parts of a Realtime channel that are used here. */
export type ChannelLike = {
  on(
    type: 'broadcast',
    filter: { event: string },
    listener: (message: { payload?: unknown }) => void,
  ): ChannelLike;
  on(type: 'presence', filter: { event: 'sync' }, listener: () => void): ChannelLike;
  /** What each connection tracks, by a key of the server's own. */
  presenceState(): Record<string, object[]>;
  subscribe(report: (status: string) => void): ChannelLike;
  track(presence: { player_id: string }): Promise<unknown>;
};

/** The parts of a Supabase client that are used here. */
export type SupabaseLike = {
  auth: {
    getSession(): Promise<{ data: { session: { user: { id: string } } | null } }>;
  };
  realtime: { setAuth(): Promise<void> };
  channel(name: string, options: { config: { private: boolean } }): ChannelLike;
  removeChannel(channel: ChannelLike): Promise<unknown>;
};

export type LobbyChannels = {
  /** Listens to a lobby, and is present in it as the player, until the returned function is called. */
  open(
    lobbyId: string,
    playerId: () => Promise<string>,
    handlers: Parameters<PartyApi['subscribe']>[1],
  ): () => void;
  /**
   * Listens to what is sent to the player, until the returned function is called. Any number may
   * listen at once.
   */
  openPlayer(
    playerId: () => Promise<string>,
    handlers: Parameters<PartyApi['subscribePlayer']>[0],
  ): () => void;
  /** The player's own id, from the session. */
  playerId(): Promise<string>;
};

// How long to wait before each new try. The last one is for every try after it.
const RETRY_MS = [1_000, 2_000, 5_000, 10_000];

/** What is particular to one kind of channel. */
type Listening = {
  topic: (playerId: string) => string;
  playerId: () => Promise<string>;
  /** Puts the listeners on a new channel. They must hear nothing once `current` says no. */
  listen: (channel: ChannelLike, current: () => boolean) => void;
  /** Each time the channel is up. */
  onJoined?: (channel: ChannelLike, playerId: string) => void;
  onStatus: (connected: boolean) => void;
};

type PlayerHandlers = Parameters<PartyApi['subscribePlayer']>[0];

export function createLobbyChannels(getSupabase: () => Promise<SupabaseLike>): LobbyChannels {
  // supabase-js gives the same channel out again, closed or not, until its removal is done. So
  // that is waited for before the next one on its topic is opened.
  const removing = new Map<string, Promise<unknown>>();

  /** Keeps a private channel open until the returned function is called. */
  function keepOpen({ topic, playerId, listen, onJoined, onStatus }: Listening): () => void {
    let stopped = false;
    let tries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // Takes the channel of the moment down. What that channel says afterwards is not heard.
    let drop = () => {};

    function retry() {
      drop();
      onStatus(false);
      const waitMs = RETRY_MS[Math.min(tries, RETRY_MS.length - 1)];
      tries += 1;
      retryTimer = setTimeout(connect, waitMs);
    }

    async function join() {
      const supabase = await getSupabase();
      // A private channel lets in only those whose token says they may.
      await supabase.realtime.setAuth();
      const id = await playerId();
      const name = topic(id);
      await removing.get(name);
      if (stopped) return;

      const channel = supabase.channel(name, { config: { private: true } });
      let current = true;
      drop = () => {
        if (!current) return;
        current = false;
        removing.set(
          name,
          supabase.removeChannel(channel).catch(() => {}),
        );
      };
      listen(channel, () => current);
      channel.subscribe((status) => {
        if (!current) return;
        if (status !== 'SUBSCRIBED') return retry();
        tries = 0;
        onStatus(true);
        onJoined?.(channel, id);
      });
    }

    function connect() {
      join().catch(() => {
        if (!stopped) retry();
      });
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      drop();
    };
  }

  // supabase-js has one channel for each topic, so all who listen to the player's share it. It is
  // open while there is anyone in `listeners`.
  const listeners = new Set<PlayerHandlers>();
  let playerConnected = false;
  let closePlayer = () => {};

  return {
    open: (lobbyId, playerId, handlers) =>
      keepOpen({
        topic: () => `lobby:${lobbyId}`,
        playerId,
        listen: (channel, current) =>
          channel
            .on('broadcast', { event: 'changed' }, ({ payload }) => {
              if (current()) handlers.onChanged((payload as { version: number }).version);
            })
            .on('broadcast', { event: 'reaction' }, ({ payload }) => {
              const { player_id, kind } = payload as { player_id: string; kind: ReactionKind };
              if (current()) handlers.onReaction(player_id, kind);
            })
            .on('presence', { event: 'sync' }, () => {
              if (current()) handlers.onPresence(playersIn(channel));
            }),
        onJoined: (channel, id) => {
          channel.track({ player_id: id }).catch(() => {}); // only the online dot is lost
        },
        onStatus: (connected) => handlers.onStatus?.(connected),
      }),

    openPlayer(playerId, handlers) {
      // A copy, so that handlers given twice count twice.
      const listener = { ...handlers };
      listeners.add(listener);

      if (listeners.size > 1) {
        if (playerConnected) listener.onStatus?.(true);
      } else {
        closePlayer = keepOpen({
          topic: (id) => `player:${id}`,
          playerId,
          listen: (channel, current) =>
            channel
              .on('broadcast', { event: 'inbox' }, () => {
                if (current()) listeners.forEach(({ onInbox }) => onInbox?.());
              })
              .on('broadcast', { event: 'ranked' }, () => {
                if (current()) listeners.forEach(({ onRanked }) => onRanked?.());
              }),
          onStatus: (connected) => {
            playerConnected = connected;
            listeners.forEach(({ onStatus }) => onStatus?.(connected));
          },
        });
      }

      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        playerConnected = false;
        closePlayer();
      };
    },

    async playerId() {
      const { data } = await (await getSupabase()).auth.getSession();
      if (!data.session) throw new Error('There is no session');
      return data.session.user.id;
    },
  };
}

/** Each player once, though they may have the lobby open in several tabs. */
function playersIn(channel: ChannelLike): string[] {
  const tracked = Object.values(channel.presenceState()).flat() as { player_id?: string }[];
  return [...new Set(tracked.flatMap(({ player_id }) => player_id ?? []))];
}
