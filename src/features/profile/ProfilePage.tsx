import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatScore } from '../../lib/format';
import type { Division, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, Card, cx } from '../../ui';
import { FriendButton } from '../friends/FriendButton';
import { AccountCard } from './AccountCard';
import { BadgeGrid } from './BadgeGrid';
import { GameList } from './GameList';
import { levelProgress } from './level';
import { NicknameForm } from './NicknameForm';

// The server numbers a player's avatar. Each pair of theme colours can be read one on the other.
const AVATAR_COLOURS = [
  'bg-selected text-on-selected',
  'bg-accent text-on-accent',
  'bg-afterglow text-on-selected',
  'bg-ink text-on-selected',
  'bg-surface-raised text-ink',
];

const DIVISIONS: Record<Division, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
};

const MEDALS = ['gold', 'silver', 'bronze'] as const;

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

function Header({ profile }: { profile: Profile }) {
  const { level, into, span } = levelProgress(profile.xp);
  return (
    <Card className="max-w-xl">
      <div className="flex items-center gap-4">
        <span
          aria-hidden="true"
          className={cx(
            'flex size-16 shrink-0 items-center justify-center rounded-full text-3xl font-black',
            AVATAR_COLOURS[profile.avatar % AVATAR_COLOURS.length],
          )}
        >
          {Array.from(profile.nickname)[0]?.toLocaleUpperCase('en-NZ')}
        </span>
        <div className="min-w-0">
          <h2 className="wrap-break-word">{profile.nickname}</h2>
          <p className="font-bold text-ink-muted">Level {level}</p>
        </div>
      </div>
      <div
        role="progressbar"
        aria-label={`Progress to level ${level + 1}`}
        aria-valuemin={0}
        aria-valuenow={into}
        aria-valuemax={span}
        aria-valuetext={`${into} of ${span} XP`}
        className="mt-5 h-3 overflow-hidden rounded-full bg-sunken"
      >
        <div className="h-full bg-selected" style={{ width: `${(into / span) * 100}%` }} />
      </div>
      <p className="mt-2 text-sm text-ink-muted">
        {formatScore(into)} of {formatScore(span)} XP to level {level + 1}
      </p>
    </Card>
  );
}

function Numbers({ profile }: { profile: Profile }) {
  const numbers = [
    ['XP', formatScore(profile.xp)],
    ['Games played', formatScore(profile.gamesPlayed)],
    ['Best score', formatScore(profile.bestScore)],
    ['Best suburb streak', formatScore(profile.bestStreak)],
    ['Daily streak', days(profile.dailyStreak)],
  ];
  if (profile.rating !== undefined) numbers.push(['Rating', formatScore(profile.rating)]);
  if (profile.division) numbers.push(['Division', DIVISIONS[profile.division]]);
  return (
    <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
      {numbers.map(([label, value]) => (
        // The label comes first for a screen reader and sits under the figure on screen.
        <div key={label} className="flex flex-col-reverse justify-end">
          <dt className="text-sm text-ink-muted">{label}</dt>
          <dd className="text-2xl font-black">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How many suburbs the player has a medal of each kind in. */
function Medals({ medals, isMe }: { medals: NonNullable<Profile['medals']>; isMe: boolean }) {
  return (
    <>
      <h2 className="mt-10 mb-4">Suburb medals</h2>
      <ul role="list" aria-label="Suburb medals" className="flex flex-wrap gap-3">
        {MEDALS.map((medal) => (
          <li
            key={medal}
            className="min-w-24 rounded-card border border-line bg-surface px-5 py-3 text-ink-muted"
          >
            <span className="text-2xl font-black text-ink">{formatScore(medals[medal])}</span> {medal}
          </li>
        ))}
      </ul>
      {/* The map there is always the caller's own. */}
      <Link to="/explore" className="mt-2 inline-flex min-h-11 items-center rounded-sm font-bold">
        {isMe ? 'See your suburb map' : 'See your own medals'}
      </Link>
    </>
  );
}

type Outcome = { attempt: number } & ({ profile: Profile } | { error: unknown });

/** One player's page: the caller's own without an id. */
function PlayerProfile({ api, id }: { api: OnlineApi; id: string | undefined }) {
  const { setProfile } = useOnline();
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.getProfile(id).then(
      (profile) => {
        if (current) setOutcome({ attempt, profile });
      },
      (error: unknown) => {
        if (current) setOutcome({ attempt, error });
      },
    );
    return () => {
      current = false;
    };
  }, [api, id, attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  if (outcome?.attempt !== attempt) {
    return (
      <p role="status" className="text-ink-muted">
        Loading profile…
      </p>
    );
  }

  if ('error' in outcome) {
    if (outcome.error instanceof GameError && outcome.error.code === 'not_allowed') {
      return <Alert className="max-w-xl">No player at that address.</Alert>;
    }
    return (
      <Alert className="max-w-xl">
        <p>The profile didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt(attempt + 1)}>
          Try again
        </Button>
      </Alert>
    );
  }

  const { profile } = outcome;
  return (
    <>
      <Header profile={profile} />
      <div className="mt-4 empty:hidden">
        {profile.isMe
          ? typeof profile.friends === 'number' && (
              <Link to="/friends" className="inline-flex min-h-11 items-center rounded-sm font-bold">
                Your friends ({profile.friends})
              </Link>
            )
          : profile.friendship && <FriendButton player={profile} friendship={profile.friendship} />}
      </div>
      <Numbers profile={profile} />

      {profile.isMe && (
        <div className="mt-9">
          <NicknameForm
            api={api}
            nickname={profile.nickname}
            onSaved={(renamed) => {
              setOutcome({ attempt, profile: renamed });
              setProfile(renamed); // the header
            }}
          />
          <div className="mt-6">
            <AccountCard isGuest={profile.isGuest} nickname={profile.nickname} />
          </div>
        </div>
      )}

      {profile.medals && <Medals medals={profile.medals} isMe={profile.isMe} />}

      <h2 className="mt-10 mb-4">Badges</h2>
      <BadgeGrid badges={profile.badges} />

      {profile.isMe && (
        <>
          <h2 className="mt-10 mb-4">Your recent games</h2>
          <GameList api={api} />
        </>
      )}
    </>
  );
}

export function ProfilePage() {
  const { id } = useParams();
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Profile</h1>
      <div className="mt-6">
        <RequireOnline>
          {/* The key starts the page again for each address, and for a new guest. */}
          {(api, me) => <PlayerProfile key={`${me.id} ${id ?? ''}`} api={api} id={id} />}
        </RequireOnline>
      </div>
    </div>
  );
}
