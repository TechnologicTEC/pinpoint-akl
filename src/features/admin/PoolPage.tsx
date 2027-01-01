import { useState, type FormEvent, type ReactNode } from 'react';
import { config, mayFillPool } from '../../app/config';
import { OFFICIAL_MAPS } from '../../data/maps';
import type { OnlineApi, PoolStatus, Profile } from '../../lib/onlineTypes';
import { GameError } from '../../lib/types';
import { useOnline } from '../../online/OnlineProvider';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, Card } from '../../ui';
import { SUBURB_COUNT, usePoolRun } from './usePoolRun';

const VERIFIED_NEEDED = 150; // a map's games are dealt by the server from here up

const count = (n: number) => n.toLocaleString('en-NZ');

/** For the site's owner: fills the pool of locations that the server deals games from. */
export function PoolPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Location pool</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        The places that online games are dealt from. Each one is checked for Street View first.
      </p>
      <div className="mt-9">
        <RequireOnline>
          {(api, profile) =>
            profile.isAdmin ? <Pool api={api} /> : <ClaimForm api={api} profile={profile} />
          }
        </RequireOnline>
      </div>
    </div>
  );
}

function ClaimForm({ api, profile }: { api: OnlineApi; profile: Profile }) {
  const { setProfile } = useOnline();
  const [code, setCode] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function claim(event: FormEvent) {
    event.preventDefault();
    if (claiming) return;
    setClaiming(true);
    setProblem(null);
    try {
      await api.claimAdmin(code.trim());
      setProfile({ ...profile, isAdmin: true });
    } catch (error) {
      setProblem(
        error instanceof GameError && error.code === 'not_allowed'
          ? 'That code isn’t right, or it has been used.'
          : 'The game server isn’t answering. Try again in a while.',
      );
      setClaiming(false);
    }
  }

  return (
    <Card className="max-w-xl">
      <form onSubmit={claim}>
        <p>This page is for the site’s owner. Enter the owner’s code to open it.</p>
        <label htmlFor="admin-code" className="mt-5 block font-extrabold">
          Owner’s code
        </label>
        <div className="mt-2 flex flex-wrap gap-3">
          <input
            id="admin-code"
            data-testid="admin-code"
            type="text"
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className="min-h-11 min-w-0 flex-1 basis-56 rounded-control border border-line-strong bg-sunken px-4 py-2 font-bold text-ink"
          />
          <Button type="submit" busy={claiming}>
            Claim
          </Button>
        </div>
        {problem && <Alert className="mt-4">{problem}</Alert>}
      </form>
    </Card>
  );
}

function Pool({ api }: { api: OnlineApi }) {
  const { pool, loadFailed, reload, activity, outcome, problem, loadSuburbs, start, pause } =
    usePoolRun(api);

  if (loadFailed) {
    return (
      <Alert className="max-w-xl">
        <p>The pool didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={reload}>
          Try again
        </Button>
      </Alert>
    );
  }
  if (!pool) {
    return (
      <p role="status" className="text-ink-muted">
        Loading the pool…
      </p>
    );
  }

  const { status, points } = pool;
  const suburbsMissing = status.suburbs < SUBURB_COUNT;
  const blocked = !mayFillPool(config)
    ? 'This copy of the site has no Google key, so it can’t check real places for this server.'
    : suburbsMissing
      ? 'Load the suburbs first: each location is given its suburb as it is saved.'
      : null;
  const running = activity === 'running' || activity === 'pausing';

  let progress = '';
  if (activity === 'loading-suburbs') progress = 'Loading the suburbs…';
  else if (activity === 'running') progress = 'Checking locations…';
  else if (activity === 'pausing') progress = 'Finishing the checks under way…';
  else if (outcome === 'paused') progress = 'Paused. Everything checked so far is saved.';
  else if (outcome === 'finished') progress = 'Finished. Every candidate has been checked.';

  return (
    <div className="grid gap-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-10">
      <Card as="section" aria-labelledby="checking-heading">
        <h2 id="checking-heading">Checking</h2>
        <dl className="mt-4 space-y-3">
          <Figure label="Suburbs loaded" testId="pool-suburbs">
            {count(status.suburbs)} of {count(SUBURB_COUNT)}
          </Figure>
          <Figure label="Candidates checked" testId="pool-checked">
            {count(status.checked.length)} of {count(points.length)}
          </Figure>
          <Figure label="Stale locations waiting" testId="pool-stale">
            {count(status.stale.length)}
          </Figure>
        </dl>

        {suburbsMissing && (
          <Button
            className="mt-6 w-full"
            busy={activity === 'loading-suburbs'}
            onClick={loadSuburbs}
          >
            Load suburbs
          </Button>
        )}

        <p className="mt-6">
          Checking runs in this browser, so keep this tab open until it finishes. It only looks
          places up, which Google doesn’t charge for.
        </p>
        <Button
          size="lg"
          data-testid="pool-start"
          className="mt-4 w-full"
          variant={running || blocked ? 'secondary' : 'primary'}
          disabled={blocked !== null}
          busy={activity === 'pausing'}
          aria-describedby={blocked ? 'start-blocked' : undefined}
          onClick={running ? pause : start}
        >
          {activity === 'pausing' ? 'Pausing…' : running ? 'Pause' : 'Start'}
        </Button>
        {blocked && (
          <p id="start-blocked" className="mt-2 text-sm text-ink-muted">
            {blocked}
          </p>
        )}
        <p role="status" className="mt-3 text-sm text-ink-muted">
          {progress}
        </p>
        {problem && <Alert className="mt-4">{problem}</Alert>}
      </Card>

      <MapTable verifiedByMap={status.verifiedByMap} />
    </div>
  );
}

type FigureProps = { label: string; testId: string; children: ReactNode };

function Figure({ label, testId, children }: FigureProps) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd data-testid={testId} className="text-right font-bold tabular-nums">
        {children}
      </dd>
    </div>
  );
}

function MapTable({ verifiedByMap }: Pick<PoolStatus, 'verifiedByMap'>) {
  return (
    <section aria-labelledby="maps-heading">
      <h2 id="maps-heading">Maps</h2>
      <p className="mt-2 text-ink-muted">
        A map goes online once it has {VERIFIED_NEEDED} verified locations.
      </p>
      <table aria-labelledby="maps-heading" className="mt-4 w-full text-left">
        <thead className="text-sm text-ink-muted">
          <tr className="border-b border-line-strong">
            <th scope="col" className="py-2 pr-3 font-bold">
              Map
            </th>
            <th scope="col" className="px-3 py-2 text-right font-bold">
              Verified
            </th>
            <th scope="col" className="py-2 pl-3 font-bold">
              Online games
            </th>
          </tr>
        </thead>
        <tbody>
          {OFFICIAL_MAPS.map(({ slug, name }) => {
            const verified = verifiedByMap[slug] ?? 0;
            return (
              <tr key={slug} data-testid={`pool-map-${slug}`} className="border-b border-line">
                <th scope="row" className="py-3 pr-3 font-bold">
                  {name}
                </th>
                <td className="px-3 py-3 text-right tabular-nums">{count(verified)}</td>
                <td className="py-3 pl-3">
                  {verified >= VERIFIED_NEEDED ? (
                    <span className="font-bold text-link">online</span>
                  ) : (
                    <span className="text-ink-muted">needs {VERIFIED_NEEDED - verified} more</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
