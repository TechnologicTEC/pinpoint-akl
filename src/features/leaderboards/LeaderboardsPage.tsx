import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatScore } from '../../lib/format';
import type { Leaderboard, LeaderboardEntry, OnlineApi, Period } from '../../lib/onlineTypes';
import type { Movement } from '../../lib/types';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, cx, SegmentedControl, Select, type SegmentedOption } from '../../ui';
import { useMaps } from '../play/useMaps';
import { DEFAULT_MAP_SLUG } from '../play/useStartGame';

// The first of each is the default. The movement labels are the play picker's.
const MOVEMENT_OPTIONS: SegmentedOption<Movement>[] = [
  { value: 'move', label: 'Moving' },
  { value: 'nomove', label: 'No moving' },
  { value: 'nmpz', label: 'Fixed view' },
];

const PERIOD_OPTIONS: SegmentedOption<Period>[] = [
  { value: 'all', label: 'All time' },
  { value: 'week', label: 'This week' },
  { value: 'day', label: 'Today' },
];

/** The option the address names, or the default when it names none of them. */
function optionValue<T extends string>(options: SegmentedOption<T>[], named: string | null): T {
  return (options.find((option) => option.value === named) ?? options[0]).value;
}

function ScoreTable({ entries }: { entries: LeaderboardEntry[] }) {
  return (
    <table data-testid="leaderboard" className="w-full border-y border-line text-left">
      <caption className="sr-only">Best scores</caption>
      <thead className="border-b border-line text-sm text-ink-muted">
        <tr>
          <th scope="col" className="w-0 py-2 pr-3 pl-2">
            Rank
          </th>
          <th scope="col" className="py-2 pr-3">
            Player
          </th>
          <th scope="col" className="w-0 py-2 pr-3 text-right">
            Level
          </th>
          <th scope="col" className="w-0 py-2 pr-2 text-right">
            Score
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line tabular-nums">
        {entries.map((entry) => (
          <tr
            key={entry.playerId}
            aria-current={entry.isMe || undefined}
            className={cx(entry.isMe && 'bg-surface-selected')}
          >
            <td className="py-1 pr-3 pl-2 text-ink-muted">{entry.rank}</td>
            <th scope="row" className="py-1 pr-3">
              <span className="flex flex-wrap items-center gap-x-2">
                <Link
                  to={`/profile/${entry.playerId}`}
                  className="inline-flex min-h-11 items-center rounded-sm wrap-anywhere"
                >
                  {entry.nickname}
                </Link>
                {entry.isMe && (
                  <span className="rounded-full bg-selected px-2 text-xs text-on-selected">
                    You
                  </span>
                )}
              </span>
            </th>
            <td className="py-1 pr-3 text-right text-ink-muted">{entry.level}</td>
            <td className="py-1 pr-2 text-right font-black">{formatScore(entry.totalScore)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Outcome = { attempt: number; board: Leaderboard | null };

/** The scores for one choice of map, movement and period. */
function Board({
  api,
  mapSlug,
  movement,
  period,
}: {
  api: OnlineApi;
  mapSlug: string;
  movement: Movement;
  period: Period;
}) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let current = true;
    api.leaderboard(mapSlug, movement, period).then(
      (board) => {
        if (current) setOutcome({ attempt, board });
      },
      () => {
        if (current) setOutcome({ attempt, board: null });
      },
    );
    return () => {
      current = false;
    };
  }, [api, mapSlug, movement, period, attempt]);

  // An outcome left over from an earlier attempt means this one is still loading.
  if (outcome?.attempt !== attempt) {
    return (
      <p role="status" className="text-ink-muted">
        Loading scores…
      </p>
    );
  }

  if (!outcome.board) {
    return (
      <Alert className="max-w-xl">
        <p>The scores didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt(attempt + 1)}>
          Try again
        </Button>
      </Alert>
    );
  }

  const { entries, me } = outcome.board;

  if (entries.length === 0) {
    return (
      <p role="status" className="text-ink-muted">
        No scores here yet. Be the first.
      </p>
    );
  }

  return (
    <>
      <ScoreTable entries={entries} />
      {me && !entries.some((entry) => entry.isMe) && (
        <p className="mt-4 font-bold">
          You’re #{me.rank} with {formatScore(me.totalScore)}.
        </p>
      )}
    </>
  );
}

/** The controls and the board they choose. The address keeps the choices. */
function Leaderboards({ api }: { api: OnlineApi }) {
  const { loading, failed, maps, retry } = useMaps();
  const [params, setParams] = useSearchParams();

  if (loading) {
    return (
      <p role="status" className="text-ink-muted">
        Loading maps…
      </p>
    );
  }

  if (failed) {
    return (
      <Alert className="max-w-xl">
        <p>The maps didn’t load.</p>
        <Button variant="secondary" className="mt-3" onClick={retry}>
          Try again
        </Button>
      </Alert>
    );
  }

  // Only games on an online map are saved on the server, so only those maps have scores.
  const onlineMaps = maps.filter((map) => map.online);
  if (onlineMaps.length === 0) {
    return <p className="text-ink-muted">Leaderboards open once the first maps are ready.</p>;
  }

  const onlineMap = (slug: string | null) => onlineMaps.find((map) => map.slug === slug);
  const selected = onlineMap(params.get('map')) ?? onlineMap(DEFAULT_MAP_SLUG) ?? onlineMaps[0];
  const movement = optionValue(MOVEMENT_OPTIONS, params.get('move'));
  const period = optionValue(PERIOD_OPTIONS, params.get('period'));

  // A change of control is not a new page: it adds no history and leaves the scroll alone.
  const choose = (key: 'map' | 'move' | 'period', value: string) =>
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        next.set(key, value);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="leaderboard-map" className="block font-extrabold">
            Map
          </label>
          <Select
            id="leaderboard-map"
            className="mt-2 sm:max-w-xs"
            value={selected.slug}
            onChange={(event) => choose('map', event.target.value)}
          >
            {onlineMaps.map((map) => (
              <option key={map.slug} value={map.slug}>
                {map.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <p id="movement-label" className="font-extrabold">
            Movement
          </p>
          <SegmentedControl
            name="movement"
            options={MOVEMENT_OPTIONS}
            value={movement}
            onChange={(value) => choose('move', value)}
            aria-labelledby="movement-label"
            className="mt-2"
          />
        </div>
        <div>
          <p id="period-label" className="font-extrabold">
            Period
          </p>
          <SegmentedControl
            name="period"
            options={PERIOD_OPTIONS}
            value={period}
            onChange={(value) => choose('period', value)}
            aria-labelledby="period-label"
            className="mt-2"
          />
        </div>
      </div>

      <div className="mt-8">
        {/* The key starts the board again for each choice, so an older answer has nowhere to go. */}
        <Board
          key={`${selected.slug} ${movement} ${period}`}
          api={api}
          mapSlug={selected.slug}
          movement={movement}
          period={period}
        />
      </div>
    </>
  );
}

export function LeaderboardsPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Leaderboards</h1>
      <div className="mt-6 max-w-3xl">
        <RequireOnline>{(api) => <Leaderboards api={api} />}</RequireOnline>
      </div>
    </div>
  );
}
