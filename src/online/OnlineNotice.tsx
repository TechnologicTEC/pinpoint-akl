import { Button } from '../ui';
import { useOnline } from './OnlineProvider';
import { useRetry } from './useRetry';

/** Under the header while a configured server cannot be reached. Nothing at any other time. */
export function OnlineNotice() {
  const { status } = useOnline();
  const { retrying, retry } = useRetry();
  if (status !== 'offline') return null;

  return (
    <div data-testid="offline-notice" role="status" className="border-y border-line bg-surface">
      <div className="shell flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
        <p>
          Online features are unavailable right now. You can still play: those games stay in this
          browser.
        </p>
        <Button variant="secondary" busy={retrying} onClick={retry}>
          {retrying ? 'Connecting…' : 'Try again'}
        </Button>
      </div>
    </div>
  );
}
