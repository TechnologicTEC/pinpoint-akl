import { useEffect, useRef } from 'react';
import { Outlet, ScrollRestoration, useLocation, useMatches } from 'react-router';

const SITE_NAME = 'Pinpoint AKL';

/** What a route in the table says about its page. Without a title, the page has the site's. */
export type PageHandle = { title: string };

/**
 * Around every page. A browser does three things when it opens a page that an in-app link would
 * otherwise skip: it starts at the top, shows the page's title and reads from the beginning.
 */
export function Root() {
  const { pathname } = useLocation();
  const handle = useMatches().at(-1)?.handle as PageHandle | undefined;
  const title = handle ? `${handle.title} | ${SITE_NAME}` : SITE_NAME;

  useEffect(() => {
    document.title = title;
  }, [title]);

  // The browser has already done this for the first page.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    const heading = document.querySelector('h1');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  );
}
