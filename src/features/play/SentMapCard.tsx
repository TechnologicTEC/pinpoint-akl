import type { ReactNode } from 'react';
import { Alert, Button } from '../../ui';
import { MapCard } from './MapCard';
import { makerLine, type SentMap } from './useMaps';

type SentMapCardProps = {
  sent: SentMap;
  selected: boolean;
  onSelect: (slug: string) => void;
  /** What goes under the card. */
  children?: ReactNode;
};

/** In a picker, the community map that the player was sent there with, or why it is not there. */
export function SentMapCard({ sent, selected, onSelect, children }: SentMapCardProps) {
  switch (sent.status) {
    case 'none':
      return null;
    case 'loading':
      return (
        <p role="status" className="mb-4 text-ink-muted">
          Loading the map…
        </p>
      );
    case 'gone':
      return (
        <Alert className="mb-4">
          That map can’t be played any more. Its maker may have taken it off the list. The official
          maps are always here.
        </Alert>
      );
    case 'failed':
      return (
        <Alert className="mb-4">
          <p>That map didn’t load.</p>
          {sent.retry && (
            <Button variant="secondary" className="mt-3" onClick={sent.retry}>
              Try again
            </Button>
          )}
        </Alert>
      );
    case 'ready':
      return (
        <div role="group" aria-label="Community map" className="mb-4">
          <MapCard
            map={sent.map}
            maker={makerLine(sent.map)}
            selected={selected}
            localOnly={false}
            onSelect={() => onSelect(sent.map.slug)}
          />
          {children}
        </div>
      );
  }
}
