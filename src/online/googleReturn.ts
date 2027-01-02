// What is in the address when Google, by way of the server, sends a player back to the site.

export type GoogleReturn = { code: string } | { error: string } | null;

function read(params: URLSearchParams): GoogleReturn {
  // The server gives its own reasons an error_code. Without one, `error` is what Google said.
  const error = params.get('error_code') || params.get('error');
  if (error) return { error };
  const code = params.get('code');
  return code ? { code } : null;
}

/** What Google's redirect left in the address, in its query or its hash. */
export function readGoogleReturn({
  search,
  hash,
}: Pick<Location, 'search' | 'hash'>): GoogleReturn {
  return read(new URLSearchParams(search)) ?? read(new URLSearchParams(hash.slice(1)));
}

/**
 * Reads the same, and at once puts the address of the player's profile in its place. It has to run
 * before the router exists, as an error in the hash is no page's address.
 */
export function takeGoogleReturn(
  location: Pick<Location, 'pathname' | 'search' | 'hash'>,
  history: Pick<History, 'replaceState'>,
): GoogleReturn {
  const returned = readGoogleReturn(location);
  if (returned) history.replaceState(null, '', `${location.pathname}#/profile`);
  return returned;
}
