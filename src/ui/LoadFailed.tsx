import { useLayoutEffect, useRef } from 'react';
import { Alert } from './Alert';
import { Button } from './Button';
import { focusHeading } from './focusHeading';

type LoadFailedProps = {
  /** What did not load, as in 'The maps'. */
  what: string;
  onRetry: () => void;
};

/** In place of what a page could not fetch. */
export function LoadFailed({ what, onRetry }: LoadFailedProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The button goes as what it asked for loads. The player carries on from the page's heading.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    return () => {
      if (document.activeElement === button) focusHeading();
    };
  }, []);

  return (
    <Alert className="max-w-xl">
      <p>{what} didn’t load.</p>
      <Button ref={buttonRef} variant="secondary" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </Alert>
  );
}
