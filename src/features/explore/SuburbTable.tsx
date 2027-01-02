import { memo, useState } from 'react';
import { formatScore } from '../../lib/format';
import type { Medal } from '../../lib/types';
import { cx, Select } from '../../ui';
import { MedalMark } from './MedalMark';
import { MEDAL_NAMES, type SuburbRecord } from './medals';
import { matchSuburb } from './search';

type Filter = 'all' | 'none' | Medal;

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'none', label: 'Not found yet' },
  { value: 'gold', label: MEDAL_NAMES.gold },
  { value: 'silver', label: MEDAL_NAMES.silver },
  { value: 'bronze', label: MEDAL_NAMES.bronze },
];

const passes = ({ medal }: SuburbRecord, filter: Filter) =>
  filter === 'all' || (medal ?? 'none') === filter;

function countText(count: number): string {
  if (count === 0) return 'No suburbs match.';
  return count === 1 ? '1 suburb' : `${count} suburbs`;
}

/** Every suburb that can be played, with the same medals and scores as the map. */
export const SuburbTable = memo(function SuburbTable({
  suburbs,
  chosen,
  onChoose,
}: {
  suburbs: SuburbRecord[];
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [typed, setTyped] = useState('');

  const playable = suburbs.filter((suburb) => suburb.playable);
  if (playable.length === 0) return <p className="text-ink-muted">No suburb can be played yet.</p>;

  const rows = playable
    .filter((suburb) => passes(suburb, filter))
    .flatMap((suburb) => {
      const match = matchSuburb(suburb, typed);
      return match ? [{ ...suburb, alias: match.alias }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en-NZ'));

  return (
    <>
      <div className="grid gap-4 min-[26rem]:grid-cols-2">
        <div>
          <label htmlFor="suburb-search" className="block font-extrabold">
            Find a suburb
          </label>
          <input
            id="suburb-search"
            type="search"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="mt-2 min-h-11 w-full min-w-0 rounded-control border border-line-strong bg-sunken px-3 text-base text-ink"
          />
        </div>
        <div>
          <label htmlFor="suburb-filter" className="block font-extrabold">
            Show
          </label>
          <Select
            id="suburb-filter"
            className="mt-2"
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
          >
            {FILTERS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <p role="status" className="mt-4 mb-2 text-sm text-ink-muted">
        {countText(rows.length)}
      </p>

      {rows.length > 0 && (
        <table className="w-full border-y border-line text-left">
          <caption className="sr-only">Your medal and best score in each suburb</caption>
          <thead className="border-b border-line text-sm text-ink-muted">
            <tr>
              <th scope="col" className="py-2 pr-3 pl-2">
                Suburb
              </th>
              <th scope="col" className="w-0 py-2 pr-4">
                Medal
              </th>
              <th scope="col" className="w-0 py-2 pr-2 text-right whitespace-nowrap">
                Best score
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line tabular-nums">
            {rows.map(({ id, name, alias, medal, best }) => (
              <tr key={id} className={cx(id === chosen && 'bg-surface-selected')}>
                <th scope="row" className="pr-3 pl-2 font-bold">
                  <button
                    type="button"
                    aria-pressed={id === chosen}
                    onClick={() => onChoose(id)}
                    className="min-h-11 w-full rounded-sm py-1 text-left leading-tight underline decoration-line-strong underline-offset-4 wrap-anywhere hover:decoration-current"
                  >
                    {name}
                  </button>
                  {alias && (
                    <span className="block pb-2 text-sm font-normal text-ink-muted">
                      Also: {alias}
                    </span>
                  )}
                </th>
                <td className="pr-4 whitespace-nowrap">
                  {medal ? (
                    <span className="flex items-center gap-2">
                      <MedalMark medal={medal} />
                      {MEDAL_NAMES[medal]}
                    </span>
                  ) : (
                    <span className="text-ink-muted">None yet</span>
                  )}
                </td>
                <td className="pr-2 text-right font-black">
                  {best === null ? (
                    <span className="font-normal text-ink-muted">
                      <span aria-hidden="true">–</span>
                      <span className="sr-only">No score yet</span>
                    </span>
                  ) : (
                    formatScore(best)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
});
