/** Lower case, with no macrons, and a space for each run of anything but letters and digits. */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Whether what is typed is part of the suburb's name or of another name for it. That other name
 * comes back where it is the only reason, as the list then has to explain itself.
 */
export function matchSuburb(
  { name, aliases }: { name: string; aliases: string[] },
  typed: string,
): { alias: string | null } | null {
  const sought = plain(typed);
  if (plain(name).includes(sought)) return { alias: null };
  const alias = aliases.find((other) => plain(other).includes(sought));
  return alias === undefined ? null : { alias };
}
