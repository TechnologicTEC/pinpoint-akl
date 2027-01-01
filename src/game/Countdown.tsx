import { useEffect, useState } from 'react';

const URGENT_S = 10;
const TICK_MS = 200; // often enough that no second is skipped

function clockText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The time left in the round. In the last ten seconds it turns into a speed-limit sign. */
export function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const ticker = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(ticker);
  }, []);

  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  const urgent = seconds <= URGENT_S;

  return (
    <div className="grid min-w-15 place-items-center px-2 sm:px-3">
      <div
        role="timer"
        aria-label="Time left"
        data-testid="hud-timer"
        data-urgent={urgent || undefined}
        className="font-extrabold tabular-nums"
      >
        {urgent ? (
          <span className="-my-3 grid size-14 place-items-center rounded-full border-[0.4rem] border-accent bg-sand-50 pt-0.5 text-2xl leading-none font-[850] tracking-tight text-harbour-950 shadow-raised transition-[scale] duration-300 ease-settle starting:scale-50">
            {seconds}
          </span>
        ) : (
          clockText(seconds)
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {urgent && 'Ten seconds left'}
      </p>
    </div>
  );
}
