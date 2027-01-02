import { useEffect, useEffectEvent } from 'react';

// Whatever Space or Enter would press or type in, ours or Google's. The maps and the panorama
// themselves are not among them: a click that places the pin leaves the focus on the map.
const INTERACTIVE =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], ' +
  '[contenteditable]:not([contenteditable="false"])';

// Where a letter is for typing, or for choosing by.
const TAKES_LETTERS = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

type GameKeys = {
  /** What moves the game on from here, if there is anything: one button, or a link in its place. */
  mainButton: () => HTMLElement | null;
  /** Left out when the player cannot do it now. */
  returnToStart?: () => void;
  faceNorth?: () => void;
  stepBack?: () => void;
  toggleMark?: () => void;
};

/**
 * Space or Enter presses the main button, R returns to the start, N faces north, Z takes the last
 * step back and C marks the spot or goes back to the one marked.
 */
export function useGameKeys(keys: GameKeys) {
  const { mainButton, returnToStart, faceNorth, stepBack, toggleMark } = keys;
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const target = event.target instanceof Element ? event.target : null;
    const isPress = event.key === 'Enter' || event.key === ' ';

    if (event.repeat) {
      // The next main button takes the focus while the key that pressed the last is still down.
      if (isPress && target && target === mainButton()) event.preventDefault();
      return;
    }
    if (isPress) {
      // The browser presses a button with either key, but follows a link with Enter alone.
      const isMainLink = target === mainButton() && target?.matches('a[href]');
      if (target?.matches(INTERACTIVE) && !(isMainLink && event.key === ' ')) return;
      event.preventDefault(); // Space would scroll the page
      mainButton()?.click();
      return;
    }
    if (target?.closest(TAKES_LETTERS)) return;
    const key = event.key.toLowerCase();
    if (key === 'r') returnToStart?.();
    if (key === 'n') faceNorth?.();
    if (key === 'z') stepBack?.();
    if (key === 'c') toggleMark?.();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
