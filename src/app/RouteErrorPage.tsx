import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Button } from '../ui';

/**
 * In place of a page that threw. Most often a file did not arrive: the connection dropped, or the
 * site was published again while this tab was open. Only a reload asks for the file again.
 */
export function RouteErrorPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  return (
    <main className="shell py-16">
      <h1 ref={headingRef} tabIndex={-1}>
        This page didn’t load
      </h1>
      <p className="mt-4 max-w-[46ch] text-lg">
        Your connection may have dropped, or the site may have been updated while you had it open.
        Reload to carry on. A game you have started is saved in this browser.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Link to="/" className="inline-flex min-h-11 items-center font-bold">
          Back to home
        </Link>
      </div>
    </main>
  );
}
