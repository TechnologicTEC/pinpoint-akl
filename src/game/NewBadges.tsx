import type { Badge } from '../lib/onlineTypes';

/** The badges a game has just earned, if any. */
export function NewBadges({ badges }: { badges: Badge[] }) {
  if (badges.length === 0) return null;
  return (
    <ul role="list" aria-label="New badges" className="flex flex-wrap gap-2">
      {badges.map(({ slug, name }) => (
        <li
          key={slug}
          data-testid="summary-badge"
          className="rounded-control border border-selected px-3 py-1 text-sm font-bold"
        >
          New badge: {name}
        </li>
      ))}
    </ul>
  );
}
