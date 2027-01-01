/** A point that may have Street View. Its number is its place in the candidate file, from 1. */
export type Candidate = { extId: number; lat: number; lng: number };

/** Candidates not yet checked, in file order. */
export function pendingCandidates(points: [number, number][], checked: number[]): Candidate[] {
  const done = new Set(checked);
  return points
    .map(([lat, lng], index) => ({ extId: index + 1, lat, lng }))
    .filter(({ extId }) => !done.has(extId));
}

/** The items in order, `size` at a time. The last batch may be short. */
export function batchesOf<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}
