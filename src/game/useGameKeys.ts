import { useEffect, useEffectEvent } from 'react';

// Whatever answers to keys itself: our controls, and the maps and the panorama.
const OWN_KEYS = 'button, a, input, select, textarea, [data-own-keys]';

type GameKeys = {
  /** The one button that moves the game on from here, if there is one. */
  mainButton: () => HTMLButtonElement | null;
  /** Left out when the player cannot do it now. */
  returnToStart?: () => void;
  faceNorth?: () => void;
};

/** Space or Enter presses the main button, R returns to the start and N faces north. */
export function useGameKeys({ mainButton, returnToStart, faceNorth }: GameKeys) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target instanceof Element ? event.target : null;
    const isPress = event.key === 'Enter' || event.key === ' ';

    if (event.repeat) {
      // The next main button takes the focus while the key that pressed the last is still down.
      if (isPress && target && target === mainButton()) event.preventDefault();
      return;
    }
    if (isPress) {
      if (target?.closest(OWN_KEYS)) return;
      event.preventDefault(); // Space would scroll the page
      mainButton()?.click();
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'r') returnToStart?.();
    if (key === 'n') faceNorth?.();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
