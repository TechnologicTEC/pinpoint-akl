import { useEffect, useEffectEvent, useId, useRef } from 'react';
import { PLATE, PLATE_BUTTON } from './plate';

type LeaveQuestionProps = {
  question: string;
  stayText: string;
  onLeave: () => void;
  /** `hadFocus` says whether the focus was on the question, and so needs somewhere to go. */
  onStay: (hadFocus: boolean) => void;
};

/** Asks before the player goes. The focus starts on staying, and Escape stays too. */
export function LeaveQuestion({ question, stayText, onLeave, onStay }: LeaveQuestionProps) {
  const questionId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const stay = () => onStay(groupRef.current?.contains(document.activeElement) ?? false);

  // Escape works wherever the focus is: it may have gone back to the map.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') stay();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-labelledby={questionId}
      className={PLATE}
      onKeyDown={(event) => {
        // The Enter that asked may still be down. It must not answer as well.
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
    >
      <p id={questionId} className="grid place-items-center px-3 text-center leading-tight sm:px-4">
        {question}
      </p>
      <button
        type="button"
        data-testid="leave-confirm"
        onClick={(event) => {
          // This comes up where the button that asked was. A double click there must only ask.
          if (event.detail <= 1) onLeave();
        }}
        className={PLATE_BUTTON}
      >
        Leave
      </button>
      <button
        type="button"
        data-testid="leave-cancel"
        autoFocus
        onClick={stay}
        className={PLATE_BUTTON}
      >
        {stayText}
      </button>
    </div>
  );
}
