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
// How many calls running have to fail before the server counts as out of reach. One may be a blip.
const LOST_AFTER = 2;
/** Before a report about Street View is sent once more, when the connection lost it. */
export const REPORT_AGAIN_MS = 2_000;

type Reaction = { id: number; playerId: string; kind: ReactionKind };

export type LobbyView =
  | { status: 'joining' }
  | {
      status: 'ready';
      state: PartyState;
      offsetMs: number; // from this device's clock to the server's
      onlineIds: string[];
      connected: boolean;
      channelFailed: boolean; // the channel is not up, though it has been tried
      unreachable: boolean; // the server itself does not answer, which a channel that is down may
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
  /** Says that Street View is not available. For a ranked match, in any phase. */
  reportDown(): void;
  rematch(): void;
  claimHost(): void;
  react(kind: ReactionKind): void;
  /** Resolves once the player is out, or the server could not be told. */
  leave(): Promise<void>;
};

type Snapshot = {
  view: LobbyView;
  busy: boolean;
  actionError: GameErrorCode | null;
  /** Why the last reaction was not sent. Reactions go beside everything else, so this does too. */
  reactError: GameErrorCode | null;
};

const JOINING: Snapshot = {
  view: { status: 'joining' },
  busy: false,
  actionError: null,
  reactError: null,
};

const codeOf = (error: unknown): GameErrorCode =>
  error instanceof GameError ? error.code : 'server_unavailable';

const matchIn = ({ match }: PartyState) => match?.matchId;
const phaseIn = ({ match }: PartyState) => [match?.matchId, match?.roundNo, match?.phase].join();

/** When the server will have a tick's work to do, by its own clock. Null when it never will. */
function nextTick(match: MatchState | null): { phase: string; at: number } | null {
  if (!match || match.phase === 'over') return null;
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
  let offsetMs = -Infinity;
  let onlineIds: string[] = [];
  let connected = false;
  let wasConnected = false;
  let channelFailed = false;
  let failures = 0; // in a row, of any calls
  let reactions: Reaction[] = [];
  let reactionCount = 0;

  let fetching = false;
  let announced = 0; // the newest version that a broadcast has told of
  let tickedPhase: string | null = null;
  let leaving: Promise<void> | null = null;
  let reacting = false;
  let nextSettings: Parameters<LobbyActions['update']> | null = null; // chosen while busy

  let unsubscribe = () => {};
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let tickTimer: ReturnType<typeof setTimeout> | undefined;
  let downTimer: ReturnType<typeof setTimeout> | undefined;
  const reactionTimers = new Set<ReturnType<typeof setTimeout>>();

  function update(changes: Partial<Snapshot>) {
    if (stopped) return;
    snapshot = { ...snapshot, ...changes };
    publish(snapshot);
  }

  function show() {
    if (!held) return;
    update({
      view: {
        status: 'ready',
        state: held,
        offsetMs,
        onlineIds,
        connected,
        channelFailed,
        unreachable: failures >= LOST_AFTER,
        reactions,
      },
    });
  }

  /** Notes whether the server answers. A refusal is an answer too. */
  async function heed<T>(call: Promise<T>): Promise<T> {
    try {
      const answer = await call;
      failures = 0;
      return answer;
    } catch (error) {
      failures = codeOf(error) === 'server_unavailable' ? failures + 1 : 0;
      throw error;
    } finally {
      show();
    }
  }

  function fail(error: unknown) {
    const code = error instanceof GameError ? error.code : 'unexpected';
    update({ view: { status: 'failed', code }, busy: false });
    stop();
  }

  function apply(state: PartyState) {
    // The time an answer takes to come is missing from its offset, so the largest is the nearest.
    offsetMs = Math.max(offsetMs, clockOffset(state.serverNow, Date.now()));
    if (stopped || (held && state.lobby.version < held.lobby.version)) return;
    // An error is about the moment it came in.
    if (held && matchIn(state) !== matchIn(held)) update({ actionError: null });
    if (held && phaseIn(state) !== phaseIn(held)) update({ reactError: null });
    held = state;
    setTickTimer();
    show();
  }

  async function fetchState() {
    if (stopped || !held || fetching) return;
    const askedFor = announced;
    fetching = true;
    try {
      apply(await heed(party.getState(held.lobby.id)));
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
      apply(await heed(party.tick(held!.match!.matchId)));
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
        channelFailed = !now;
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
    clearTimeout(downTimer);
    reactionTimers.forEach(clearTimeout);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  /** Does one thing at a time: a press while another is under way is ignored. */
  async function act(call: (state: PartyState) => Promise<PartyState | null | void>) {
    if (stopped || !held || snapshot.busy) return;
    update({ busy: true, actionError: null });
    try {
      const state = await heed(call(held));
      if (state) apply(state);
      update({ busy: false });
    } catch (error) {
      update({ busy: false, actionError: codeOf(error) });
    }
    const settings = nextSettings;
    nextSettings = null;
    if (settings && held.lobby.status === 'open') changeSettings(...settings);
  }

  /** Settings chosen while something is under way wait for it, as the last of them is what counts. */
  function changeSettings(...settings: Parameters<LobbyActions['update']>) {
    if (snapshot.busy) nextSettings = settings;
    else void act(({ lobby }) => party.updateLobby(lobby.id, ...settings));
  }

  /** Reactions have a turn of their own, so that one never holds up a guess. */
  async function react(kind: ReactionKind) {
    if (stopped || !held || reacting) return;
    reacting = true;
    update({ reactError: null });
    try {
      await heed(party.react(held.lobby.id, kind));
    } catch (error) {
      update({ reactError: codeOf(error) });
    }
    reacting = false;
  }

  /** This goes beside everything else too, as it may come while anything is under way. */
  async function reportDown(matchId: string, isLastTry = false) {
    try {
      apply(await heed(party.reportDown(matchId)));
    } catch (error) {
      if (stopped || isLastTry || codeOf(error) !== 'server_unavailable') return;
      downTimer = setTimeout(() => void reportDown(matchId, true), REPORT_AGAIN_MS);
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
    update: changeSettings,
    start: () => void act(({ lobby }) => party.startMatch(lobby.id)),
    guess: (pin) => void act((state) => guess(state, pin)),
    reportBad: () =>
      void act(async ({ match }) => match && party.reportBad(match.matchId, match.roundNo)),
    reportDown: () => {
      const matchId = held?.match?.matchId;
      if (!stopped && matchId) void reportDown(matchId);
    },
    rematch: () => void act(({ lobby }) => party.rematch(lobby.id)),
    claimHost: () => void act(({ lobby }) => party.claimHost(lobby.id)),
    react: (kind) => void react(kind),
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
      reportDown: () => lobby.current?.actions.reportDown(),
      rematch: () => lobby.current?.actions.rematch(),
      claimHost: () => lobby.current?.actions.claimHost(),
      react: (kind) => lobby.current?.actions.react(kind),
      leave: async () => lobby.current?.actions.leave(),
    }),
    [],
  );

  // What is left of another lobby is not shown while this one is being joined.
  return { ...(latest.code === code ? latest.snapshot : JOINING), actions };
}
