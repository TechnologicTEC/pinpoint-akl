import { useEffect, useState, type ReactNode } from 'react';

const KNOWN_AFTER_MS = 100;

/**
 * What a round came to, read out as it appears. A screen reader passes over a live region that
 * arrives with words already in it. So the region comes first, and its words are kept from the
 * screen reader, though not from the eye, until it can have noticed.
 */
export function LiveNote({ className, children }: { className?: string; children: ReactNode }) {
  const [known, setKnown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setKnown(true), KNOWN_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" className={className}>
      {/* The key makes them new, which is what is read out. */}
      <div key={String(known)} aria-hidden={!known || undefined}>
        {children}
      </div>
    </div>
  );
}
