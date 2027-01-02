import { useState, type ReactNode } from 'react';
import type { PanoTrail } from '../lib/types';
import { cx } from '../ui';
import { PLATE, PLATE_BUTTON } from './plate';

// The words need a wide screen. On a low one the two signs share a row, which takes a wider one.
const WORDS_ONLY =
  'hidden [@media(min-width:48rem)_and_(min-height:32.01rem)]:inline [@media(min-width:72rem)]:inline';
const ICON_ONLY =
  '[@media(min-width:48rem)_and_(min-height:32.01rem)]:hidden [@media(min-width:72rem)]:hidden';

type ViewButtonProps = {
  testId: string;
  name: string;
  shortcut: string;
  disabled?: boolean;
  onPress: () => void;
  className?: string;
  /** The paths of its icon, for a narrow screen. */
  children: ReactNode;
};

function ViewButton(props: ViewButtonProps) {
  const { testId, name, shortcut, disabled = false, onPress, className, children } = props;
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={name}
      aria-keyshortcuts={shortcut}
      title={`${name} (${shortcut})`}
      // Not `disabled`, which would drop the focus as the last step is taken back. The next Enter
      // would then press the main button instead.
      aria-disabled={disabled}
      onClick={() => {
        if (!disabled) onPress();
      }}
      className={cx(
        PLATE_BUTTON,
        'grid min-w-11 place-items-center max-sm:px-2',
        disabled && 'cursor-not-allowed text-sand-50/50 hover:bg-transparent active:bg-transparent',
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className={cx('size-6 fill-none stroke-current stroke-[2.25]', ICON_ONLY)}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
      <span className={WORDS_ONLY}>{name}</span>
    </button>
  );
}

type ViewControlsProps = {
  trail: PanoTrail;
  /** Each is left out when the player cannot do it. */
  onReturnToStart?: () => void;
  onStepBack?: () => void;
  onToggleMark?: () => void;
};

/** Ways back along the street: to the start, to the last panorama and to a marked spot. */
export function ViewControls(props: ViewControlsProps) {
  const { trail, onReturnToStart, onStepBack, onToggleMark } = props;
  const { canUndo, marked } = trail;

  const [wasMarked, setWasMarked] = useState(marked);
  const [news, setNews] = useState('');
  if (marked !== wasMarked) {
    setWasMarked(marked);
    // Going back to the mark is a step in itself. With none to take back, the mark went with its
    // street.
    setNews(marked ? 'Spot marked.' : canUndo ? 'Back at your mark.' : '');
  }

  if (!onReturnToStart && !onStepBack && !onToggleMark) return null;
  return (
    <div role="group" aria-label="View" className="flex">
      <div className={PLATE}>
        {onReturnToStart && (
          <ViewButton
            testId="return-to-start"
            name="Back to start"
            shortcut="R"
            onPress={onReturnToStart}
          >
            <path d="M5 5v14M20 12H9.5M14 7l-5 5 5 5" />
          </ViewButton>
        )}
        {onStepBack && (
          <ViewButton
            testId="step-back"
            name="Step back"
            shortcut="Z"
            disabled={!canUndo}
            onPress={onStepBack}
          >
            <path d="M9 5L4.5 9.5 9 14M5 9.5h9a5 5 0 0 1 0 10h-3" />
          </ViewButton>
        )}
        {onToggleMark && (
          <ViewButton
            testId="mark-spot"
            name={marked ? 'Back to your mark' : 'Mark this spot'}
            shortcut="C"
            onPress={onToggleMark}
            // As wide with either name, so that nothing moves from under the pointer.
            className="[@media(min-width:48rem)_and_(min-height:32.01rem)]:min-w-44 [@media(min-width:72rem)]:min-w-44"
          >
            <path d="M6 21V4" />
            <path d="M6 4.5h12l-3 4 3 4H6z" className={marked ? 'fill-current' : undefined} />
          </ViewButton>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {news}
      </p>
    </div>
  );
}
