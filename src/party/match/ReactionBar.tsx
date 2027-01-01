import type { Ref } from 'react';
import type { ReactionKind } from '../../lib/partyTypes';
import { Button } from '../../ui';
import { REACTION_LABELS, REACTIONS } from './matchText';

type ReactionBarProps = {
  /** Those that have just come, oldest first. Whoever keeps them drops each after a moment. */
  reactions: { id: number; playerId: string; kind: ReactionKind }[];
  nameOf: (playerId: string) => string;
  /** Why the last one was not sent. */
  note: string | null;
  onReact: (kind: ReactionKind) => void;
  ref?: Ref<HTMLDivElement>;
};

/** A word to the others: six to send, and above them what has just been said. */
export function ReactionBar({ reactions, nameOf, note, onReact, ref }: ReactionBarProps) {
  return (
    <div ref={ref} role="group" aria-label="Reactions" className="relative">
      <div className="pointer-events-none absolute bottom-full left-0 mb-2 flex flex-col items-start gap-1">
        {/* Always here, so that what appears in it is read out: each once, as it comes. */}
        <div
          data-testid="reactions"
          aria-live="polite"
          aria-relevant="additions"
          className="flex flex-col items-start gap-1"
        >
          {reactions.map(({ id, playerId, kind }) => (
            <p
              key={id}
              className="rounded-control bg-sand-50 px-3 pt-1 pb-0.5 font-bold text-harbour-950 shadow-raised"
            >
              {nameOf(playerId)}: <strong className="font-[850]">{REACTION_LABELS[kind]}</strong>
            </p>
          ))}
        </div>
        <p role="status" className="rounded-control bg-sunken px-3 py-1 text-sm font-bold empty:sr-only">
          {note}
        </p>
      </div>
      <div className="grid grid-cols-6 gap-1 rounded-card bg-sunken/90 p-1 md:w-60 md:grid-cols-3 xl:w-auto xl:grid-cols-6">
        {REACTIONS.map(([kind, label]) => (
          <Button
            key={kind}
            variant="secondary"
            data-testid={`reaction-${kind}`}
            className="px-1! text-sm! xl:min-w-16"
            onClick={() => onReact(kind)}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
