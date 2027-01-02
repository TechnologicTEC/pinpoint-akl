import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { OnlineNotice } from '../online/OnlineNotice';
import { useOnline } from '../online/OnlineProvider';
import { Button, cx, Wordmark } from '../ui';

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
    <nav ref={navRef} aria-label="Main">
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
    </nav>
  );
}

/** The chrome around every page except the game screen and a party's pages, which are full-bleed. */
export function AppLayout() {
  return (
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
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <footer className="shrink-0 border-t border-line">
        <div className="shell flex justify-end py-1 text-sm">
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
  );
}
