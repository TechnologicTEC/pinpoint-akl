import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { InboxNotice } from '../online/InboxNotice';
import { InboxProvider, useInbox } from '../online/InboxProvider';
import { OnlineNotice } from '../online/OnlineNotice';
import { useOnline } from '../online/OnlineProvider';
import { Button, cx, Wordmark } from '../ui';
import { hearRequests, requestsHeard } from './requestsHeard';

const PAGES = [
  { to: '/play', label: 'Play' },
  { to: '/daily', label: 'Daily' },
  { to: '/streak', label: 'Streak' },
  { to: '/party', label: 'Party' },
  { to: '/ranked', label: 'Ranked' },
  { to: '/maps', label: 'Maps' },
  { to: '/explore', label: 'Explore' },
  { to: '/leaderboards', label: 'Leaderboards' },
];

const NAV_LINK =
  'inline-flex min-h-11 items-center rounded-sm px-1 font-bold text-ink no-underline ' +
  'decoration-selected decoration-2 underline-offset-8 hover:underline aria-[current=page]:underline';

/** How many friend requests wait. Null while that is not known. */
function useRequestCount(): number | null {
  const online = useOnline();
  const { inbox } = useInbox();
  if (online.status !== 'online') return null;
  return inbox?.requests ?? online.profile.friendRequests ?? null;
}

/** Reads out a friend request that comes while the site is open. The count shows it to the eye. */
function RequestNews() {
  const online = useOnline();
  const { inbox } = useInbox();
  const count = useRequestCount();
  const player = online.status === 'online' ? online.profile.id : null;
  const [told, setTold] = useState(() => ({ count: requestsHeard(player), words: '' }));
  // Until the inbox answers, the profile of a player with friends may be behind what was last heard.
  const behind =
    online.status === 'online' &&
    (online.profile.friends ?? 0) > 0 &&
    !inbox &&
    told.count !== null;
  // Set while rendering. Not while the count is unknown: what it was before still counts.
  if (count !== null && !behind && count !== told.count) {
    const isNews = told.count !== null && count > told.count;
    const others = count > 1 ? ` ${count} are waiting.` : '';
    setTold({ count, words: isNews ? `New friend request.${others}` : '' });
  }
  useEffect(() => {
    if (player !== null && told.count !== null) hearRequests(player, told.count);
  }, [player, told.count]);

  return (
    <p aria-live="polite" data-testid="request-news" className="sr-only">
      {told.words}
    </p>
  );
}

/** The friend requests waiting, which leads to them. Nothing when there are none. */
function RequestCount() {
  const count = useRequestCount();
  if (!count) return null;

  return (
    <Link
      to="/friends"
      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-sm text-ink no-underline"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-5">
        <circle cx="10" cy="6.5" r="3.5" stroke="currentColor" strokeWidth="1.8" />
        <path
          d="M3.5 17c.6-3.6 3.2-5.4 6.5-5.4s5.9 1.8 6.5 5.4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
      <span
        aria-hidden="true"
        className="min-w-6 rounded-full bg-accent px-1.5 text-center text-sm font-bold text-on-accent"
      >
        {count}
      </span>
      <span className="sr-only">
        {count} friend {count === 1 ? 'request' : 'requests'}
      </span>
    </Link>
  );
}

/** The links across the header or, below 1,024 px, in a menu that drops from it. */
function MainNav() {
  const online = useOnline();
  const { key } = useLocation();
  const linksId = useId();
  const navRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const [menu, setMenu] = useState({ open: false, at: key });
  // Opening any page closes the menu. Set while rendering, so it never shows on the new page.
  if (menu.at !== key) setMenu({ open: false, at: key });
  const { open } = menu;

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The link that has the focus is about to be hidden.
      if (navRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
      setMenu((now) => ({ ...now, open: false }));
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  return (
    <nav
      ref={navRef}
      aria-label="Main"
      className="flex items-center gap-2"
      // The open menu covers the page that the focus goes on to. With nowhere that the focus goes, the
      // press may be on a link here: not every browser gives one the focus.
      onBlur={({ relatedTarget, currentTarget }) => {
        if (open && relatedTarget && !currentTarget.contains(relatedTarget)) {
          setMenu((now) => ({ ...now, open: false }));
        }
      }}
    >
      <Button
        ref={buttonRef}
        variant="secondary"
        className="lg:hidden"
        aria-expanded={open}
        aria-controls={linksId}
        onClick={() => setMenu({ open: !open, at: key })}
      >
        Menu
      </Button>
      <ul
        id={linksId}
        role="list"
        className={cx(
          'flex lg:items-center lg:gap-2 xl:gap-5',
          'max-lg:absolute max-lg:inset-x-0 max-lg:top-full max-lg:z-30 max-lg:flex-col',
          'max-lg:border-y max-lg:border-line max-lg:bg-surface max-lg:py-2 max-lg:shadow-raised',
          'max-lg:px-[clamp(1rem,4vw,2rem)]', // as the shell has
          !open && 'max-lg:hidden',
        )}
      >
        {PAGES.map(({ to, label }) => (
          <li key={to}>
            <NavLink to={to} className={cx(NAV_LINK, 'max-lg:flex')}>
              {label}
            </NavLink>
          </li>
        ))}
        {online.status === 'online' && (
          <li className="max-lg:border-t max-lg:border-line">
            {/* `end`: another player's profile is not this page. */}
            <NavLink
              to="/profile"
              end
              data-testid="nav-profile"
              className={cx(NAV_LINK, 'max-lg:flex')}
            >
              <span className="truncate lg:max-w-48 xl:max-w-none">
                {online.profile.nickname}
              </span>
            </NavLink>
          </li>
        )}
      </ul>
      {/* Beside the nickname, and beside the menu button where the links are in the menu. */}
      <RequestCount />
    </nav>
  );
}

/** The chrome around every page except the game screen and a party's pages, which are full-bleed. */
export function AppLayout() {
  const online = useOnline();
  // A server from before Phase 4 says nothing of friends.
  const hasFriendsPage = online.status === 'online' && typeof online.profile.friends === 'number';

  return (
    <InboxProvider>
      <div className="flex min-h-dvh flex-col">
        <header className="shell relative flex h-16 shrink-0 items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-sm text-xl whitespace-nowrap text-ink no-underline"
          >
            <Wordmark />
          </Link>
          <MainNav />
        </header>
        <OnlineNotice />
        <InboxNotice />
        <RequestNews />
        <main className="flex flex-1 flex-col">
          <Outlet />
        </main>
        <footer className="shrink-0 border-t border-line">
          <div className="shell flex justify-end gap-5 py-1 text-sm">
            {hasFriendsPage && (
              <Link to="/friends" className="inline-flex min-h-11 items-center rounded-sm px-1">
                Friends
              </Link>
            )}
            <Link
              to="/about"
              data-testid="about-link"
              className="inline-flex min-h-11 items-center rounded-sm px-1"
            >
              About and credits
            </Link>
          </div>
        </footer>
      </div>
    </InboxProvider>
  );
}
