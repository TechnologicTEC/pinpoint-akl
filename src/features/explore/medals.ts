import { formatScore } from '../../lib/format';
import type { ExplorerProgress } from '../../lib/onlineTypes';
import type { Medal } from '../../lib/types';

/** From the least to the best. */
const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

/** The best round score in a suburb that earns each medal, as on the server. */
export const MEDAL_FROM: Record<Medal, number> = { bronze: 2500, silver: 4000, gold: 4750 };

export const MEDAL_NAMES: Record<Medal, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
};

/** Mixed from the theme's colours. Each has the theme's darkest ink on it at 4.5:1 or better. */
export const MEDAL_FILLS: Record<Medal, string> = {
  bronze: 'color-mix(in srgb, var(--color-afterglow) 55%, var(--color-pohutukawa-700))',
  silver: 'color-mix(in srgb, var(--color-harbour-500) 40%, var(--color-sand-50))',
  // Between the afterglow's orange and the tide's teal lies a yellow.
  gold: 'color-mix(in oklch, var(--color-afterglow) 75%, var(--color-tide-300))',
};

export function medalFor(score: number): Medal | null {
  return MEDALS.findLast((medal) => score >= MEDAL_FROM[medal]) ?? null;
}

/** The medal above the one this score earns, or null when there is none better. */
export function nextMedal(score: number): { medal: Medal; from: number } | null {
  const medal = MEDALS.find((each) => score < MEDAL_FROM[each]);
  return medal ? { medal, from: MEDAL_FROM[medal] } : null;
}

export type Tally = { found: number; total: number } & Record<Medal, number>;

/**
 * How many of the suburbs that can be played the player has found, which is to have a medal there, and
 * all their medals: those count for good, even where there is nowhere left to play.
 */
export function tally({ suburbs, available }: ExplorerProgress): Tally {
  const counts: Tally = { found: 0, total: available.length, gold: 0, silver: 0, bronze: 0 };
  const playable = new Set(available);
  for (const { suburbId, bestScore } of suburbs) {
    const medal = medalFor(bestScore);
    if (!medal) continue;
    if (playable.has(suburbId)) counts.found += 1;
    counts[medal] += 1;
  }
  return counts;
}

/** What a player has done in one suburb. */
export type SuburbRecord = {
  id: string;
  name: string;
  aliases: string[];
  best: number | null;
  medal: Medal | null;
  playable: boolean;
};

/** One suburb in words, as in 'Ponsonby: best 4,120, silver. Gold needs 4,750.' */
export function describeSuburb({
  name,
  best,
  playable,
}: Pick<SuburbRecord, 'name' | 'best' | 'playable'>): string {
  if (best === null && !playable) return `${name} can’t be played yet.`;

  const soFar =
    best === null
      ? 'no score yet'
      : `best ${formatScore(best)}, ${medalFor(best) ?? 'no medal yet'}`;
  const next = nextMedal(best ?? 0);
  if (!playable) return `${name}: ${soFar}. It can’t be played right now.`;
  if (!next) return `${name}: ${soFar}.`;
  return `${name}: ${soFar}. ${MEDAL_NAMES[next.medal]} needs ${formatScore(next.from)}.`;
}
