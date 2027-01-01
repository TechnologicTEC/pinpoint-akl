import { useEffect, useRef } from 'react';
import { focusHeading } from '../ui';
import { useOnline } from './OnlineProvider';

/**
 * For a Try again button that goes away once the site is online. It stays, busy, until the server
 * has answered. Then whoever pressed it carries on from the page's heading.
 */
export function useRetry() {
  const online = useOnline();
  const { status } = online;
  const retrying = online.status === 'offline' && online.retrying;
  const pressed = useRef(false);

  useEffect(() => {
    if (retrying) return;
    // The focus falls to the body when the button goes. Anywhere else, the player has moved on.
    const lostFocus = document.activeElement === document.body;
    if (pressed.current && status === 'online' && lostFocus) focusHeading();
    pressed.current = false;
  }, [status, retrying]);

  return {
    retrying,
    retry() {
      pressed.current = true;
      online.retry();
    },
  };
}
