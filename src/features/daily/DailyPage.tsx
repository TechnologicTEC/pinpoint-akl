import { useEffect } from 'react';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import { useOnline } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { AucklandDate, ChallengeView } from '../challenge/ChallengePage';

function streakText(days: number): string {
  return `Your daily streak: ${days} ${days === 1 ? 'day' : 'days'}`;
}

function Daily({ api, profile }: { api: OnlineApi; profile: Profile }) {
  const { refreshProfile } = useOnline();
  // A daily finished since the site was opened has moved the streak on.
  useEffect(() => refreshProfile(), [refreshProfile]);

  return (
    <ChallengeView
      api={api}
      intro={({ dailyDate }) => (
        <>
          {dailyDate && (
            <h2>
              <AucklandDate date={dailyDate} />
            </h2>
          )}
          <p className="mt-1 text-ink-muted">{streakText(profile.dailyStreak)}</p>
        </>
      )}
      playLabel="Play today’s daily"
      playTestId="daily-play"
    />
  );
}

export function DailyPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Daily challenge</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        The same streets for everyone, with one go each. A new set comes out every day.
      </p>
      <div className="mt-8">
        <RequireOnline>{(api, profile) => <Daily api={api} profile={profile} />}</RequireOnline>
      </div>
    </div>
  );
}

export default DailyPage;
