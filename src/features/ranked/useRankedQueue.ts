import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { OnlineApi, RankedStatus } from '../../lib/onlineTypes';
import type { PartyApi } from '../../lib/partyTypes';
import { GameError, type GameErrorCode } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { useParty } from '../../party/context';

// The server drops a player it has not heard from for 15 s.
const ASK_AGAIN_MS = 3_000;
// How many calls running have to fail before the server counts as out of reach. One may be a blip.
const LOST_AFTER = 2;
// How many times the page of a player who has gone asks to take them out. By the last the server has
// dropped them by itself.
const LEAVE_TRIES = 6;

export type RankedView =
  | { status: 'loading' }
  | { status: 'failed' }
  | {
      status: 'idle';
      standing: RankedStatus;
      error: GameErrorCode | null; // why the player could not join the queue
    }
  | {
      status: 'looking';
      standing: RankedStatus | null; // null until the server has said anything
      /** Since when, on this device's clock, and the gap allowed by now. Null until in the queue. */
      wait: { since: number; gap: number | null } | null;
      stopping: boolean;
      unreachable: boolean;
    }
  /** A match was under way when the player came to the page. */
  | { status: 'matched'; standing: RankedStatus; code: string };

const codeOf = (error: unknown): GameErrorCode =>
  error instanceof GameError ? error.code : 'server_unavailable';

let visits = 0; // to the page, in this tab

/** Runs the queue for the page until `leave` is called, telling `publish` of every change. */
function visitQueue(
  api: OnlineApi,
  party: PartyApi,
  publish: (view: RankedView) => void,
  openMatch: (code: string) => void,
) {
  const visit = ++visits;
  let left = false; // the page has gone, or the match is being opened
  let looking = false;
  let stopping = false;
  let inQueue = false; // as far as is known: then the server is asked every few seconds
  let mayBeQueued = true; // until the server has said that the player is not
  let standing: RankedStatus | null = null;
  let wait: { since: number; gap: number | null } | null = null;
  let failures = 0; // in a row
  let latest = 0; // the number of the newest request
  let joined: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | null = null;

  /** Only the answer to the newest request counts: a slower one is about the past. */
  function request(
    call: Promise<RankedStatus>,
    onAnswer: (answer: RankedStatus) => void,
    onFailure: (code: GameErrorCode) => void,
  ) {
    const mine = ++latest;
    clearTimeout(timer);
    call.then(
      (answer) => {
        if (left || mine !== latest) return;
        failures = 0;
        standing = answer;
        mayBeQueued = answer.status === 'waiting';
        onAnswer(answer);
      },
      (error: unknown) => {
        if (left || mine !== latest) return;
        failures += 1;
        onFailure(codeOf(error));
      },
    );
  }

  function showLooking() {
    const unreachable = failures >= LOST_AFTER;
    publish({ status: 'looking', standing, wait, stopping, unreachable });
  }

  function rest() {
    looking = stopping = inQueue = false;
    clearTimeout(timer);
    unsubscribe?.();
    unsubscribe = null;
  }

  function showIdle(now: RankedStatus, error: GameErrorCode | null = null) {
    rest();
    publish({ status: 'idle', standing: now, error });
  }

  function end() {
    left = true;
    rest();
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  function open(code: string) {
    end();
    openMatch(code);
  }

  /** Finds out how the player stands. `error` is why they could not join just before. */
  function arrive(error: GameErrorCode | null = null) {
    request(
      api.rankedStatus(),
      (answer) => {
        if (answer.status === 'waiting') {
          looking = true;
          keepLooking(answer);
        } else if (answer.status === 'matched' && answer.code !== null) {
          rest();
          publish({ status: 'matched', standing: answer, code: answer.code });
        } else showIdle(answer, error);
      },
      () => {
        rest();
        publish({ status: 'failed' });
      },
    );
  }

  /** Joining was not answered, and may have been done. Asks until the server says which it was. */
  function askWhetherJoined() {
    request(
      api.rankedStatus(),
      (answer) =>
        answer.status === 'idle' ? showIdle(answer, 'server_unavailable') : keepLooking(answer),
      () => {
        showLooking();
        timer = setTimeout(askWhetherJoined, ASK_AGAIN_MS);
      },
    );
  }

  function ask() {
    request(api.rankedStatus(), keepLooking, () => {
      showLooking();
      timer = setTimeout(ask, ASK_AGAIN_MS);
    });
  }

  function keepLooking(answer: RankedStatus) {
    if (answer.status === 'matched' && answer.code !== null) return open(answer.code);
    if (answer.status === 'idle' && document.visibilityState === 'visible') {
      // The server gave up on a tab that was asleep. It is awake now.
      return join((code) => {
        if (code !== 'server_unavailable') return showIdle(answer, code);
        showLooking();
        timer = setTimeout(ask, ASK_AGAIN_MS);
      });
    }
    if (answer.status === 'waiting') {
      // The time an answer takes to come is missing from it, so the earliest start is the nearest.
      const since = Date.now() - (answer.waitedS ?? 0) * 1_000;
      wait = { since: Math.min(since, wait?.since ?? since), gap: answer.gap };
    }
    inQueue = true;
    unsubscribe ??= party.subscribePlayer({ onRanked: askNow });
    showLooking();
    timer = setTimeout(ask, ASK_AGAIN_MS);
  }

  function join(onFailure: (code: GameErrorCode) => void) {
    wait = null;
    inQueue = false;
    mayBeQueued = true;
    const call = api.rankedEnqueue();
    joined = call.catch(() => {});
    request(
      call,
      (answer) => (answer.status === 'idle' ? showIdle(answer) : keepLooking(answer)),
      (code) => {
        mayBeQueued = code === 'server_unavailable'; // and not when it has refused
        onFailure(code);
      },
    );
  }

  function find() {
    if (looking || left) return;
    looking = true;
    failures = 0;
    showLooking();
    join((code) => {
      if (code === 'server_unavailable') {
        showLooking();
        askWhetherJoined();
      } else if (standing) showIdle(standing, code);
      else arrive(code);
    });
  }

  /** Asks until the server answers: until then the player may be given a match. */
  function cancel() {
    request(
      // The server must not hear of this before it has heard that the player joined.
      joined.then(() => api.rankedCancel()),
      (answer) =>
        answer.status === 'matched' && answer.code !== null
          ? open(answer.code) // it was made first
          : showIdle(answer),
      () => {
        showLooking();
        timer = setTimeout(cancel, ASK_AGAIN_MS);
      },
    );
  }

  function stop() {
    if (!looking || stopping || left) return;
    stopping = true;
    inQueue = false;
    cancel();
    showLooking();
  }

  function askNow() {
    if (inQueue) ask();
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') askNow();
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  function leave() {
    const wasLooking = looking;
    end();
    if (mayBeQueued) void joined.then(() => takeOut(wasLooking, LEAVE_TRIES));
  }

  /** Takes a player who has gone from the page off the queue. */
  async function takeOut(wasLooking: boolean, tries: number) {
    try {
      const { status, code } = await api.rankedCancel();
      // A match that was made first goes on without the player, who would lose it.
      if (wasLooking && status === 'matched' && code !== null) openMatch(code);
    } catch {
      if (tries === 1) return;
      setTimeout(() => {
        // Once they are back, that visit looks after their place.
        if (visit === visits) void takeOut(wasLooking, tries - 1);
      }, ASK_AGAIN_MS);
    }
  }

  return { arrive, find, stop, leave };
}

/** Whether the page was opened to look for a match at once. */
const asksToFind = (state: unknown) => (state as { find?: unknown } | null)?.find === true;

/**
 * The queue for a ranked duel, for as long as the page is open. It goes to the match once there is
 * one. For use where the server is online.
 */
export function useRankedQueue(): { view: RankedView; find(): void; stop(): void } {
  const online = useOnline();
  const party = useParty();
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const api = online.status === 'online' ? online.api : null;
  const [view, setView] = useState<RankedView>({ status: 'loading' });
  const visit = useRef<ReturnType<typeof visitQueue> | null>(null);

  const openMatch = useEffectEvent((code: string) =>
    void navigate(`/party/${code}`, { state: { found: true } }),
  );
  const begin = useEffectEvent((entered: ReturnType<typeof visitQueue>) => {
    if (!asksToFind(state)) return entered.arrive();
    entered.find();
    // Once is enough: the browser keeps the state for a reload and for the way back.
    void navigate(pathname, { replace: true, state: null, preventScrollReset: true });
  });

  useEffect(() => {
    if (!api) return;
    const entered = visitQueue(api, party, setView, (code) => openMatch(code));
    visit.current = entered;
    begin(entered);
    return entered.leave;
  }, [api, party]);

  return {
    view,
    find: () => visit.current?.find(),
    stop: () => visit.current?.stop(),
  };
}
