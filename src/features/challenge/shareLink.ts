/** The link that opens a challenge, on whichever copy of the site the player is using. */
export function shareLink(slug: string): string {
  const [page] = window.location.href.split('#');
  return `${page}#/c/${slug}`;
}
