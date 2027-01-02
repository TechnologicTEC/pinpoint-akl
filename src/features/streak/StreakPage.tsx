import { useEffect } from 'react';
import type { Profile } from '../../lib/onlineTypes';
import { useOnline } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button } from '../../ui';
import { MapCard } from '../play/MapCard';
import { SentMapCard } from '../play/SentMapCard';
import { useMapChoice, useMaps } from '../play/useMaps';
import { useStartStreak } from './useStartStreak';

/** The player's best streak, the maps to play on and the button that starts. */
function StreakStart({ profile }: { profile: Profile }) {
  const { refreshProfile } = useOnline();
  // A game finished since the site was opened may have raised the best streak.
  useEffect(() => refreshProfile(), [refreshProfile]);

  const { loading, failed, maps, retry } = useMaps();
  const { start, starting, error } = useStartStreak();
  const onlineMaps = maps.filter((map) => map.online);
  const { sent, selected, choose } = useMapChoice(onlineMaps);

  return (
    <>
      <p className="text-lg font-bold">Your best streak: {profile.bestStreak}</p>

      <h2 id="streak-map" className="mt-8">
        Choose a map
      </h2>
      <div className="mt-4 max-lg:[&_button]:scroll-mb-28">
        <SentMapCard
          sent={sent}
          selected={sent.status === 'ready' && selected === sent.map}
          onSelect={choose}
        />
        {loading && (
          <p role="status" className="text-ink-muted">
            Loading maps…
          </p>
        )}
        {failed && (
          <Alert>
            <p>The maps didn’t load.</p>
            <Button variant="secondary" className="mt-3" onClick={retry}>
              Try again
            </Button>
          </Alert>
        )}
        {!loading && !failed && onlineMaps.length === 0 && (
          <p className="text-ink-muted">
            No map is ready for Suburb Streak right now. Check back soon.
          </p>
        )}
        {onlineMaps.length > 0 && (
          <div
            role="group"
            aria-labelledby="streak-map"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            {onlineMaps.map((map) => (
              <MapCard
                key={map.slug}
                map={map}
                selected={map === selected}
                localOnly={false}
                onSelect={() => choose(map.slug)}
              />
            ))}
          </div>
        )}
      </div>

      {/* On a narrow screen the button stays in view below the list. */}
      <div className="mt-8 max-lg:sticky max-lg:bottom-0 max-lg:border-t max-lg:border-line max-lg:bg-page max-lg:py-3">
        <Button
          size="lg"
          data-testid="streak-start"
          className="w-full lg:w-80"
          disabled={!selected}
          busy={starting}
          onClick={() => {
            if (selected) start(selected.slug);
          }}
        >
          {starting ? 'Starting…' : 'Start'}
        </Button>
        {error && <Alert className="mt-4 lg:max-w-xl">{error}</Alert>}
      </div>
    </>
  );
}

export function StreakPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Suburb Streak</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        Look around each street and drop your pin anywhere in the suburb it’s in. Every right suburb
        adds one to your streak, and the first wrong one ends it.
      </p>
      <div className="mt-8">
        <RequireOnline>{(_api, profile) => <StreakStart profile={profile} />}</RequireOnline>
      </div>
    </div>
  );
}

export default StreakPage;
