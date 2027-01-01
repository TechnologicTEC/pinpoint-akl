import { useEffect, useMemo, useRef, useState } from 'react';
import type { MatchState, PartyApi, PartyMode, PartyState, ReactionKind } from '../lib/partyTypes';
import { GameError, type GameErrorCode, type GameSettings, type LatLng } from '../lib/types';
import { clockOffset } from './clock';
import { useParty } from './context';

const POLL_MS = 5_000;
const REACTION_MS = 3_000;
// The server takes guesses until 2 s after the deadline. The rest is for clocks that disagree.
const TICK_AFTER_DEADLINE_MS = 2_200;
const TICK_AFTER_RESULTS_MS = 200;
// Before another tick, when one has not ended the phase.
const TICK_AGAIN_MS = 2_000;

type Reaction = { id: number; playerId: string; kind: ReactionKind };

export type LobbyView =
  | { status: 'joining' }
  | {
      status: 'ready';
      state: PartyState;
      offsetMs: number; // from this device's clock to the server's
      onlineIds: string[];
      connected: boolean;
      reactions: Reaction[];
    }
  | { status: 'failed'; code: GameErrorCode | 'unexpected' };

type LobbyActions = {
  setReady(ready: boolean): void;
  setTeam(team: 1 | 2): void;
  update(mode: PartyMode, mapSlug: string, settings: GameSettings): void;
  start(): void;
  guess(pin: LatLng): void;
  reportBad(): void;
  rematch(): void;
  react(kind: ReactionKind): void;
  /** Resolves once the player is out, or the server could not be told. */
  leave(): Promise<void>;
};

type Snapshot = { view: LobbyView; busy: boolean; actionError: GameErrorCode | null };

const JOINING: Snapshot = { view: { status: 'joining' }, busy: false, actionError: null };

/** When the server will have a tick's work to do, by its own clock. Null when it never will. */
function nextTick(match: MatchState | null): { phase: string; at: number } | null {
  if (match?.status !== 'active') return null;
  const [endsAt, afterMs] =
    match.phase === 'guessing'
      ? [match.deadline, TICK_AFTER_DEADLINE_MS]
      : [match.phaseEndsAt, TICK_AFTER_RESULTS_MS];
  if (endsAt === null) return null;
  return {
    phase: [match.matchId, match.roundNo, match.phase, endsAt].join(),
    at: Date.parse(endsAt) + afterMs,
  };
}

/**
 * Joins the lobby and keeps up with it until `stop` is called, telling `publish` of every change.
 * Stopping is not leaving: whoever reloads the page comes back to the same lobby.
 */
function enterLobby(party: PartyApi, code: string, publish: (snapshot: Snapshot) => void) {
  let stopped = false;
  let snapshot = JOINING;
  let held: PartyState | null = null;
  let offsetMs = 0;
  let onlineIds: string[] = [];
  let connected = false;
  let wasConnected = false;
  let reactions: Reaction[] = [];
  let reactionCount = 0;

  let fetching = false;
  let announced = 0; // the newest version that a broadcast has told of
  let tickedPhase: string | null = null;
  let leaving: Promise<void> | null = null;

  let unsubscribe = () => {};
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let tickTimer: ReturnType<typeof setTimeout> | undefined;
  const reactionTimers = new Set<ReturnType<typeof setTimeout>>();

  function update(changes: Partial<Snapshot>) {
    if (stopped) return;
    snapshot = { ...snapshot, ...changes };
    publish(snapshot);
  }

  function show() {
    if (!held) return;
    update({
      view: { status: 'ready', state: held, offsetMs, onlineIds, connected, reactions },
    });
  }

  function fail(error: unknown) {
    const code = error instanceof GameError ? error.code : 'unexpected';
    update({ view: { status: 'failed', code }, busy: false });
    stop();
  }

  function apply(state: PartyState) {
    if (stopped || (held && state.lobby.version < held.lobby.version)) return;
    held = state;
    offsetMs = clockOffset(state.serverNow, Date.now());
    setTickTimer();
    show();
  }

  async function fetchState() {
    if (stopped || !held || fetching) return;
    const askedFor = announced;
    fetching = true;
    try {
      apply(await party.getState(held.lobby.id));
    } catch (error) {
      // Gone to another lobby in another tab, say. After any other failure the next fetch may do.
      if (error instanceof GameError && error.code === 'not_in_lobby') fail(error);
    }
    fetching = false;
    if (announced > askedFor && announced > held.lobby.version) void fetchState();
  }

  function setTickTimer() {
    clearTimeout(tickTimer);
    const next = nextTick(held?.match ?? null);
    if (stopped || !next) return;
    const waitMs = next.at - (Date.now() + offsetMs);
    const leastMs = next.phase === tickedPhase ? TICK_AGAIN_MS : 0;
    tickTimer = setTimeout(() => void tick(next.phase), Math.max(waitMs, leastMs));
  }

  async function tick(phase: string) {
    tickedPhase = phase;
    try {
      apply(await party.tick(held!.match!.matchId));
    } catch {
      // Another player's tick may have come first. If not, this phase needs another.
      setTickTimer();
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') void fetchState();
  }

  function listen(lobbyId: string) {
    unsubscribe = party.subscribe(lobbyId, {
      onChanged(version) {
        announced = Math.max(announced, version);
        if (held && version > held.lobby.version) void fetchState();
      },
      onReaction(playerId, kind) {
        const reaction = { id: ++reactionCount, playerId, kind };
        reactions = [...reactions, reaction];
        const timer = setTimeout(() => {
          reactionTimers.delete(timer);
          reactions = reactions.filter((kept) => kept !== reaction);
          show();
        }, REACTION_MS);
        reactionTimers.add(timer);
        show();
      },
      onPresence(ids) {
        onlineIds = ids;
        show();
      },
      onStatus(now) {
        // What was broadcast while it was away has been missed.
        if (now && !connected && wasConnected) void fetchState();
        connected = now;
        wasConnected ||= now;
        show();
      },
    });
    pollTimer = setInterval(() => void fetchState(), POLL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  function stop() {
    stopped = true;
    unsubscribe();
    unsubscribe = () => {};
    clearInterval(pollTimer);
    clearTimeout(tickTimer);
    reactionTimers.forEach(clearTimeout);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  /** Does one thing at a time: a press while another is under way is ignored. */
  async function act(call: (state: PartyState) => Promise<PartyState | null | void>) {
    if (stopped || !held || snapshot.busy) return;
    update({ busy: true, actionError: null });
    try {
      const state = await call(held);
      if (state) apply(state);
      update({ busy: false });
    } catch (error) {
      const code = error instanceof GameError ? error.code : 'server_unavailable';
      update({ busy: false, actionError: code });
    }
  }

  async function guess({ match }: PartyState, pin: LatLng): Promise<PartyState | null> {
    if (!match) return null;
    try {
      return await party.guess(match.matchId, match.roundNo, pin);
    } catch (error) {
      const overtaken =
        error instanceof GameError &&
        (error.code === 'already_guessed' || error.code === 'round_over');
      if (!overtaken) throw error;
      void fetchState();
      return null;
    }
  }

  async function leave() {
    update({ busy: true, actionError: null });
    stop();
    try {
      await party.leaveLobby((await joined).lobby.id);
    } catch {
      // The player goes all the same.
    }
  }

  const joined = party.joinLobby(code);
  joined.then((state) => {
    if (stopped) return;
    apply(state);
    listen(state.lobby.id);
  }, fail);

  const actions: LobbyActions = {
    setReady: (ready) => void act(({ lobby }) => party.setReady(lobby.id, ready)),
    setTeam: (team) => void act(({ lobby }) => party.setTeam(lobby.id, team)),
    update: (mode, mapSlug, settings) =>
      void act(({ lobby }) => party.updateLobby(lobby.id, mode, mapSlug, settings)),
    start: () => void act(({ lobby }) => party.startMatch(lobby.id)),
    guess: (pin) => void act((state) => guess(state, pin)),
    reportBad: () =>
      void act(async ({ match }) => match && party.reportBad(match.matchId, match.roundNo)),
    rematch: () => void act(({ lobby }) => party.rematch(lobby.id)),
    react: (kind) => void act(({ lobby }) => party.react(lobby.id, kind)),
    leave: () => (leaving ??= leave()),
  };
  return { actions, stop };
}

/** The lobby with this code, joined for as long as the page is open, and what can be done there. */
export function useLobby(code: string): Snapshot & { actions: LobbyActions } {
  const party = useParty();
  const [latest, setLatest] = useState({ code, snapshot: JOINING });
  const lobby = useRef<ReturnType<typeof enterLobby> | null>(null);

  useEffect(() => {
    const entered = enterLobby(party, code, (snapshot) => setLatest({ code, snapshot }));
    lobby.current = entered;
    return entered.stop;
  }, [party, code]);

  const actions = useMemo<LobbyActions>(
    () => ({
      setReady: (ready) => lobby.current?.actions.setReady(ready),
      setTeam: (team) => lobby.current?.actions.setTeam(team),
      update: (mode, mapSlug, settings) => lobby.current?.actions.update(mode, mapSlug, settings),
      start: () => lobby.current?.actions.start(),
      guess: (pin) => lobby.current?.actions.guess(pin),
      reportBad: () => lobby.current?.actions.reportBad(),
      rematch: () => lobby.current?.actions.rematch(),
      react: (kind) => lobby.current?.actions.react(kind),
      leave: async () => lobby.current?.actions.leave(),
    }),
    [],
  );

  // What is left of another lobby is not shown while this one is being joined.
  return { ...(latest.code === code ? latest.snapshot : JOINING), actions };
}
