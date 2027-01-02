import { useEffect, useReducer } from 'react';
import type { GameErrorCode } from '../../lib/types';

/** What the match screen asks of the server, other than to pass a reaction on. */
export type RequestKind = 'guess' | 'report' | 'rematch' | 'claim';

type Request = {
  kind: RequestKind;
  /** The phase and the street it was asked in. */
  phase: string;
  street: string | null;
  call: () => void;
};
type Failure = { phase: string; code: GameErrorCode };

type Requests = {
  /** A guess first, then the oldest, and at most one of each kind. */
  waiting: Request[];
  /** The last one given to the lobby: what the lobby's `busy` and `actionError` are about. */
  sent: Request | null;
  /** How those before it ended, which the lobby no longer says. */
  failures: Partial<Record<RequestKind, Failure>>;
};

type Step =
  | { type: 'ask'; request: Request }
  | { type: 'drop'; request: Request }
  | { type: 'send'; request: Request; lastError: GameErrorCode | null };

function step({ waiting, sent, failures }: Requests, next: Step): Requests {
  const { kind } = next.request;
  const others = waiting.filter((request) => request.kind !== kind);
  switch (next.type) {
    case 'ask':
      return {
        // The clock is running for a guess, and for nothing else.
        waiting: kind === 'guess' ? [next.request, ...others] : [...others, next.request],
        sent,
        failures: { ...failures, [kind]: undefined },
      };
    case 'drop':
      return { waiting: others, sent, failures };
    case 'send': {
      const kept = { ...failures };
      if (sent && next.lastError) kept[sent.kind] = { phase: sent.phase, code: next.lastError };
      kept[kind] = undefined;
      return { waiting: others, sent: next.request, failures: kept };
    }
  }
}

/**
 * The lobby does one thing at a time, ignores what is asked meanwhile, and has one `busy` and one
 * `actionError` for everything. This gives it one request after another, and tells for each kind
 * whether it is under way and how the last one failed.
 */
export function useRequests(lobby: {
  busy: boolean;
  actionError: GameErrorCode | null;
  phase: string;
  street: string | null;
}) {
  const { busy, actionError, phase, street } = lobby;
  const [{ waiting, sent, failures }, dispatch] = useReducer(step, {
    waiting: [],
    sent: null,
    failures: {},
  });

  const request = waiting.at(0);
  useEffect(() => {
    if (busy || !request) return;
    // None of them makes sense once the phase or the street has changed.
    if (request.phase !== phase || request.street !== street) {
      dispatch({ type: 'drop', request });
      return;
    }
    dispatch({ type: 'send', request, lastError: actionError });
    request.call();
  }, [busy, request, phase, street, actionError]);

  const isSent = (kind: RequestKind) => sent?.kind === kind && sent.phase === phase;

  return {
    ask: (kind: RequestKind, call: () => void) =>
      dispatch({ type: 'ask', request: { kind, phase, street, call } }),
    /** From the press until the answer, in the phase it was asked in. */
    isUnderWay: (kind: RequestKind) =>
      (busy && isSent(kind)) ||
      waiting.some((held) => held.kind === kind && held.phase === phase),
    /** Why the last of its kind failed, if that was in this phase. */
    errorOf: (kind: RequestKind): GameErrorCode | null => {
      if (isSent(kind) && actionError) return actionError;
      const failure = failures[kind];
      return failure?.phase === phase ? failure.code : null;
    },
  };
}
