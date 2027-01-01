/** The XP at which a level starts. The server's `level_for` is the other way round. */
export function xpForLevel(level: number): number {
  return 50 * (level - 1) ** 2;
}

/** The level an amount of XP reaches, how far into it that is, and how much XP the level spans. */
export function levelProgress(xp: number): { level: number; into: number; span: number } {
  const level = Math.floor(Math.sqrt(xp / 50)) + 1;
  const start = xpForLevel(level);
  return { level, into: xp - start, span: xpForLevel(level + 1) - start };
}
