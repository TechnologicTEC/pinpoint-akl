import type { Movement } from './types';

const scoreFormat = new Intl.NumberFormat('en-NZ', { maximumFractionDigits: 0 });

/**
 * A distance in metres for display: whole metres below 999.5 m ('840 m'), kilometres
 * with one decimal below 99.95 km ('3.2 km'), whole kilometres from there up ('120 km').
 */
export function formatDistance(m: number): string {
  // Each step is decided on the rounded value, so a unit never shows its own
  // overflow ('1000 m', '100.0 km').
  const metres = Math.round(m);
  if (metres < 1000) return `${metres} m`;
  const tenthsOfKm = Math.round(m / 100);
  if (tenthsOfKm < 1000) return `${(tenthsOfKm / 10).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}

/** A score with its thousands grouped by a comma: '4,493'. */
export function formatScore(n: number): string {
  return scoreFormat.format(n);
}

export const MOVEMENT_LABELS: Record<Movement, string> = {
  move: 'Moving',
  nomove: 'No moving',
  nmpz: 'Fixed view',
};

/** A round's time limit: '45 s', '2 min', or 'Off' when there is none. */
export function formatTimeLimit(seconds: number | null): string {
  if (seconds === null) return 'Off';
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
}
