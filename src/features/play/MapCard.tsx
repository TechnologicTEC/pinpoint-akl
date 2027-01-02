import type { MapInfo } from '../../lib/types';
import { ChoiceCard, MapLocator } from '../../ui';

function locationCount(count: number): string {
  return `${count.toLocaleString('en-NZ')} ${count === 1 ? 'location' : 'locations'}`;
}

type MapCardProps = {
  map: MapInfo;
  /** Who made it, for a community map. */
  maker?: string;
  selected: boolean;
  /** Games on it are not saved on the server. */
  localOnly: boolean;
  onSelect: () => void;
};

/** One map in the picker: where it is, what it is called and how much there is to play. */
export function MapCard({ map, maker, selected, localOnly, onSelect }: MapCardProps) {
  return (
    <ChoiceCard selected={selected} onClick={onSelect} data-testid={`map-card-${map.slug}`}>
      <span className="flex items-start gap-4">
        <MapLocator bounds={map.bounds} className="w-[4.5rem]" />
        <span className="block min-w-0 flex-1">
          <span className="block text-lg leading-tight font-extrabold wrap-anywhere">{map.name}</span>
          {maker && <span className="mt-1 block text-sm font-bold wrap-anywhere">{maker}</span>}
          <span className="mt-1 block text-sm text-ink-muted wrap-anywhere">{map.description}</span>
          <span className="mt-2 block text-sm font-bold">{locationCount(map.locationCount)}</span>
          {localOnly && (
            <span className="mt-1 block text-sm text-ink-muted">
              Not on the leaderboards yet. This game stays in this browser.
            </span>
          )}
        </span>
      </span>
    </ChoiceCard>
  );
}
