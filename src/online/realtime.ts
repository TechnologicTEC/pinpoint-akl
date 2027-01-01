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
  /** The player's own id, from the session. */
  playerId(): Promise<string>;
};

// How long to wait before each new try. The last one is for every try after it.
const RETRY_MS = [1_000, 2_000, 5_000, 10_000];

export function createLobbyChannels(getSupabase: () => Promise<SupabaseLike>): LobbyChannels {
  // supabase-js gives the same channel out again, closed or not, until its removal is done. So
  // that is waited for before the next one is opened.
  let removing: Promise<unknown> = Promise.resolve();

  return {
    open(lobbyId, playerId, handlers) {
      let stopped = false;
      let tries = 0;
      let retryTimer: ReturnType<typeof setTimeout> | undefined;
      // Takes the channel of the moment down. What that channel says afterwards is not heard.
      let drop = () => {};

      function retry() {
        drop();
        handlers.onStatus?.(false);
        const waitMs = RETRY_MS[Math.min(tries, RETRY_MS.length - 1)];
        tries += 1;
        retryTimer = setTimeout(connect, waitMs);
      }

      async function join() {
        const supabase = await getSupabase();
        // A private channel lets in only those whose token says they may.
        await supabase.realtime.setAuth();
        const id = await playerId();
        await removing;
        if (stopped) return;

        const channel = supabase.channel(`lobby:${lobbyId}`, { config: { private: true } });
        let current = true;
        drop = () => {
          if (!current) return;
          current = false;
          removing = supabase.removeChannel(channel).catch(() => {});
        };
        channel
          .on('broadcast', { event: 'changed' }, ({ payload }) => {
            if (current) handlers.onChanged((payload as { version: number }).version);
          })
          .on('broadcast', { event: 'reaction' }, ({ payload }) => {
            const { player_id, kind } = payload as { player_id: string; kind: ReactionKind };
            if (current) handlers.onReaction(player_id, kind);
          })
          .on('presence', { event: 'sync' }, () => {
            if (current) handlers.onPresence(playersIn(channel));
          })
          .subscribe((status) => {
            if (!current) return;
            if (status !== 'SUBSCRIBED') return retry();
            tries = 0;
            handlers.onStatus?.(true);
            channel.track({ player_id: id }).catch(() => {}); // only the online dot is lost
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
