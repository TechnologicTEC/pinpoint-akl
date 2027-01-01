import type { Profile } from '../../lib/onlineTypes';
import { cx } from '../../ui';

// Auckland's day, wherever the page is read.
const dayFormat = new Intl.DateTimeFormat('en-NZ', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Pacific/Auckland',
});

/** The day of a moment the server gave, as in '1 Jan 2027'. */
export function Day({ iso }: { iso: string }) {
  return <time dateTime={iso}>{dayFormat.format(new Date(iso))}</time>;
}

/** Every badge there is: the earned ones with their day, the rest dimmed. */
export function BadgeGrid({ badges }: { badges: Profile['badges'] }) {
  return (
    <ul
      role="list"
      aria-label="Badges"
      className="grid gap-3 min-[30rem]:grid-cols-2 lg:grid-cols-4"
    >
      {badges.map(({ slug, name, description, awardedAt }) => (
        <li
          key={slug}
          className={cx(
            'flex flex-col rounded-card border p-4',
            // Dimmed by colour and outline, not opacity, which would make the words hard to read.
            awardedAt ? 'border-selected bg-surface' : 'border-dashed border-line text-ink-muted',
          )}
        >
          <h3>{name}</h3>
          <p className="mt-1 text-sm text-ink-muted">{description}</p>
          <p className={cx('mt-auto pt-3 text-sm font-bold', awardedAt && 'text-selected')}>
            {awardedAt ? (
              <>
                Earned <Day iso={awardedAt} />
              </>
            ) : (
              'Not yet earned'
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
