import { Link, NavLink, Outlet } from 'react-router';
import { Wordmark } from '../ui';

/** The chrome around every page except the game screen, which is full-bleed. */
export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="shell flex h-16 shrink-0 items-center justify-between gap-4">
        <Link to="/" className="rounded-sm text-xl text-ink no-underline">
          <Wordmark />
        </Link>
        <nav aria-label="Main">
          <NavLink
            to="/play"
            className="rounded-sm px-1 py-2 font-bold text-ink no-underline decoration-selected decoration-2 underline-offset-8 hover:underline aria-[current=page]:underline"
          >
            Play
          </NavLink>
        </nav>
      </header>
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <footer className="shrink-0 border-t border-line">
        <div className="shell flex justify-end py-2 text-sm">
          <Link to="/about" data-testid="about-link" className="rounded-sm px-1 py-2">
            About and credits
          </Link>
        </div>
      </footer>
    </div>
  );
}
