import type { Division } from '../../lib/onlineTypes';

type DivisionInfo = { slug: Division; name: string; from: number };

/** From the lowest up, each with the rating it starts at. */
export const DIVISIONS: DivisionInfo[] = [
  { slug: 'bronze', name: 'Bronze', from: 0 },
  { slug: 'silver', name: 'Silver', from: 900 },
  { slug: 'gold', name: 'Gold', from: 1_100 },
  { slug: 'platinum', name: 'Platinum', from: 1_300 },
  { slug: 'diamond', name: 'Diamond', from: 1_500 },
];

/** The division that a rating is in. */
export function divisionAt(rating: number): DivisionInfo {
  return DIVISIONS.findLast(({ from }) => rating >= from) ?? DIVISIONS[0];
}

/** The division after this rating's, or null from the top one. */
export function nextDivision(rating: number): { name: string; pointsAway: number } | null {
  const next = DIVISIONS.find(({ from }) => from > rating);
  return next ? { name: next.name, pointsAway: next.from - rating } : null;
}
