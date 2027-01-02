import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { CommunityMap, MapSort, OnlineApi } from '../../lib/onlineTypes';
import { RequireOnline } from '../../online/RequireOnline';
import { Alert, Button, focusHeading, SegmentedControl, type SegmentedOption } from '../../ui';
import { CommunityMapCard } from './CommunityMapCard';

type Tab = MapSort | 'mine';

// The first is the default.
const TABS: SegmentedOption<Tab>[] = [
  { value: 'plays', label: 'Most played' },
  { value: 'likes', label: 'Most liked' },
  { value: 'new', label: 'Newest' },
  { value: 'mine', label: 'Yours' },
];

type Listed = { maps: CommunityMap[]; page: number; hasMore: boolean };

/** A page of the list, added to the pages before it. */
function joined(had: Listed | null, next: Listed): Listed {
  if (!had) return next;
  // The order may have changed since the page before, and brought a map down with it.
  const seen = new Set(had.maps.map((map) => map.slug));
  return { ...next, maps: [...had.maps, ...next.maps.filter((map) => !seen.has(map.slug))] };
}

/** One tab's maps. */
function MapList({ api, tab }: { api: OnlineApi; tab: Tab }) {
  const [listed, setListed] = useState<Listed | null>(null);
  const [request, setRequest] = useState({ page: 1 }); // a new object asks again
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const { page } = request;
    // The player's own maps come all at once.
    const answer =
      tab === 'mine'
        ? api.myMaps().then((maps) => ({ maps, page, hasMore: false }))
        : api.browseMaps(tab, page);
    answer.then(
      (next) => {
        if (current) setListed((had) => joined(page === 1 ? null : had, next));
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [api, tab, request]);

  // The button that shows the last page goes. The player carries on at the first map it brought.
  const firstNew = useRef<HTMLLIElement>(null);
  const [firstNewAt, setFirstNewAt] = useState(-1);
  useEffect(() => {
    if (document.activeElement === document.body) firstNew.current?.focus({ preventScroll: true });
  }, [listed]);

  function ask(page: number) {
    setFailed(false);
    setRequest({ page });
  }

  const failure = failed && (
    <Alert className="max-w-xl">
      <p>The maps didn’t load.</p>
      <Button
        variant="secondary"
        className="mt-3"
        onClick={() => {
          ask(request.page);
          focusHeading(); // this button goes at once
        }}
      >
        Try again
      </Button>
    </Alert>
  );

  if (!listed) {
    return (
      failure || (
        <p role="status" className="text-ink-muted">
          Loading maps…
        </p>
      )
    );
  }

  const { maps, page, hasMore } = listed;
  if (maps.length === 0) {
    return (
      <div role="status">
        <p>{tab === 'mine' ? 'You haven’t made a map yet.' : 'No maps here yet.'}</p>
        <Link to="/maps/new" className="mt-1 inline-flex min-h-11 items-center rounded-sm font-bold">
          Make a map
        </Link>
      </div>
    );
  }

  const loadingMore = request.page > page;
  return (
    <>
      <ul role="list" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {maps.map((map, index) => (
          <CommunityMapCard
            key={map.slug}
            ref={index === firstNewAt ? firstNew : undefined}
            api={api}
            map={map}
          />
        ))}
      </ul>
      <div className="mt-6">
        {failure ||
          (hasMore && (
            <Button
              variant="secondary"
              className="w-full sm:w-auto"
              busy={loadingMore}
              onClick={() => {
                setFirstNewAt(maps.length);
                ask(page + 1);
              }}
            >
              {loadingMore ? 'Loading maps…' : 'Show more'}
            </Button>
          ))}
      </div>
    </>
  );
}

/** The tabs and the list they choose. The address keeps the choice. */
function Maps({ api }: { api: OnlineApi }) {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(({ value }) => value === params.get('sort')) ?? TABS[0]).value;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SegmentedControl
          name="maps"
          options={TABS}
          value={tab}
          // A change of tab is not a new page: it adds no history and leaves the scroll alone.
          onChange={(sort) => setParams({ sort }, { replace: true, preventScrollReset: true })}
          aria-label="Which maps"
          className="w-full sm:w-[30rem]"
        />
        <Link
          to="/maps/new"
          data-testid="map-new"
          className="inline-flex min-h-11 items-center justify-center rounded-control bg-accent px-5 font-bold text-on-accent no-underline transition-colors duration-150 hover:bg-accent-hover active:bg-accent-pressed max-sm:w-full"
        >
          Make a map
        </Link>
      </div>
      <div className="mt-6">
        {/* The key starts the list again for each tab, so an older answer has nowhere to go. */}
        <MapList key={tab} api={api} tab={tab} />
      </div>
    </>
  );
}

export function MapsPage() {
  return (
    <div className="shell pt-8 pb-16 sm:pt-12">
      <h1>Maps</h1>
      <p className="mt-3 max-w-[46ch] text-lg text-ink-muted">
        Corners of Auckland picked out by other players. Play one on your own or with friends, or
        make your own.
      </p>
      <div className="mt-8">
        <RequireOnline>{(api) => <Maps api={api} />}</RequireOnline>
      </div>
    </div>
  );
}
