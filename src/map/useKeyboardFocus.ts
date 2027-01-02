import {
  useEffect,
  useRef,
  useState,
  type DOMAttributes,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';

// Shift alone, as in a shift-click, and browser shortcuts are not somebody using the keyboard here.
const isShortcut = (event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>) =>
  event.key === 'Shift' || event.ctrlKey || event.metaKey || event.altKey;

/**
 * Whether the keyboard focus is somewhere inside the element that is given the handlers: focus
 * that arrived by key, or a key used since. Tracked here rather than read from `:focus-visible`,
 * which leaves it to the browser what a script's focus() after a click matches (Google's map may
 * call one), and which jsdom matches for any focus.
 */
export function useKeyboardFocus() {
  const [focused, setFocused] = useState(false);
  const byPointer = useRef(false);

  // The last thing the player used, wherever it was, says how the focus comes to arrive.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!isShortcut(event)) byPointer.current = false;
    };
    const onPointer = () => {
      byPointer.current = true;
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);

  const handlers: DOMAttributes<HTMLElement> = {
    onFocus: () => setFocused(!byPointer.current),
    onBlur: (event: FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    },
    onPointerDownCapture: () => setFocused(false),
    onKeyDownCapture: (event) => {
      if (!isShortcut(event)) setFocused(true);
    },
  };

  return { focused, handlers };
}
