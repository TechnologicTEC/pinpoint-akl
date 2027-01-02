import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { Button, Card } from '../ui';
import { useOnline } from './OnlineProvider';
import { useRetry } from './useRetry';

/**
 * For what only works with the server. It goes inside the page's column, under the page's
 * heading, and shows its children once online. `phase4` is for a page whose features a server from
 * before Phase 4 does not have: the site may be newer than its server for a while.
 */
export function RequireOnline({
  phase4 = false,
  children,
}: {
  phase4?: boolean;
  children: (api: OnlineApi, profile: Profile) => ReactNode;
}) {
  const online = useOnline();
  const { retrying, retry } = useRetry();

  const isMissing = phase4 && online.status === 'online' && online.profile.rating === undefined;
  if (online.status === 'online' && !isMissing) return children(online.api, online.profile);

  if (online.status === 'connecting') {
    return (
      <p role="status" className="text-ink-muted">
        Connecting…
      </p>
    );
  }

  return (
    <Card data-testid="online-required" className="max-w-xl">
      <p className="text-lg">
        {isMissing && 'This isn’t available yet. Check back soon.'}
        {online.status === 'offline' &&
          'This needs the game server, which can’t be reached right now.'}
        {online.status === 'off' &&
          'This needs the game server, which this copy of the site doesn’t have.'}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-7 gap-y-4">
        {online.status === 'offline' && (
          <Button busy={retrying} onClick={retry}>
            {retrying ? 'Connecting…' : 'Try again'}
          </Button>
        )}
        <Link to="/play" className="inline-flex min-h-11 items-center font-bold">
          Play a solo game
        </Link>
      </div>
    </Card>
  );
}
