const SITE_NAME = 'Pinpoint AKL';

/** What the browser's tab says for a page. Without a title of its own, it has the site's. */
export function pageTitle(title?: string): string {
  return title ? `${title} | ${SITE_NAME}` : SITE_NAME;
}
