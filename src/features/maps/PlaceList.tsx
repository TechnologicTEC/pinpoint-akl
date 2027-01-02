import { useEffect, useRef } from 'react';
import type { MapPlace } from '../../lib/types';
import { Button, cx } from '../../ui';
import { placeCount, suburbOf } from './mapText';

type PlaceListProps = {
  places: MapPlace[];
  selectedId: number | null;
  /** Whether places can be removed. */
  editable: boolean;
  /** The selected place is being removed. */
  removing: boolean;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
  onSeeStreet: (place: MapPlace) => void;
};

/** A map's places, oldest first. This is the way to them from the keyboard too. */
export function PlaceList({
  places,
  selectedId,
  editable,
  removing,
  onSelect,
  onRemove,
  onSeeStreet,
}: PlaceListProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // A place chosen on the map may be out of sight in a long list. Only the list scrolls to it: the
  // map the player is using stays where it is.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[data-selected]');
    if (!list || !item) return;
    const top = item.offsetTop - list.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [selectedId]);

  // The Remove button goes with its place.
  const lastCount = useRef(places.length);
  useEffect(() => {
    const fewer = places.length < lastCount.current;
    lastCount.current = places.length;
    if (fewer && document.activeElement === document.body) headingRef.current?.focus();
  }, [places.length]);

  return (
    <section>
      <h2 ref={headingRef} tabIndex={-1} className="rounded-sm">
        {placeCount(places.length)}
      </h2>
      {places.length === 0 ? (
        <p className="mt-3 text-ink-muted">
          Click the map wherever a round should start. Each spot is checked for Street View first.
        </p>
      ) : (
        <ol
          role="list"
          ref={listRef}
          className="mt-3 max-h-96 divide-y divide-line overflow-y-auto rounded-control border border-line"
        >
          {places.map((place, index) => {
            const selected = place.id === selectedId;
            return (
              <li
                key={place.id}
                data-selected={selected || undefined}
                className={cx(selected && 'bg-surface-selected')}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(place.id)}
                  className={cx(
                    'flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2 text-left font-bold -outline-offset-2',
                    !selected && 'hover:bg-surface-raised',
                  )}
                >
                  <span>
                    {index + 1}. {suburbOf(place)}
                  </span>
                  {place.stale && <span className="text-sm text-danger">Not loading</span>}
                </button>
                {selected && (
                  <div className="px-4 pb-4">
                    {place.stale && (
                      <p className="mb-3">
                        Players say this street doesn’t load. Remove it, or add one nearby.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-3">
                      <Button
                        variant="secondary"
                        data-testid="map-see-street"
                        onClick={() => onSeeStreet(place)}
                      >
                        See the street
                      </Button>
                      {editable && (
                        <Button
                          variant="secondary"
                          busy={removing}
                          onClick={() => onRemove(place.id)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
