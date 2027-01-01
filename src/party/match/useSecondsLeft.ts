import { useEffect, useState } from 'react';
import { secondsLeft } from '../clock';

/**
 * Whole seconds until `deadline`, counted on the server's clock. Key the component that uses it by
 * the deadline: it notes the time as it mounts, and then each time a second runs out.
 */
export function useSecondsLeft(deadline: string, offsetMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function waitASecond() {
      const leftMs = Date.parse(deadline) - (Date.now() + offsetMs);
      if (leftMs <= 0) return;
      timer = setTimeout(
        () => {
          setNow(Date.now());
          waitASecond();
        },
        leftMs % 1000 || 1000, // a whole second left has all of it to run
      );
    }
    waitASecond();
    return () => clearTimeout(timer);
  }, [deadline, offsetMs]);

  return secondsLeft(deadline, offsetMs, now);
}
