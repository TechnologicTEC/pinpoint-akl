// FNV-1a over the string's UTF-16 code units, giving an unsigned 32-bit integer.
function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function toSeed(seed: number | string): number {
  // A whole number is used as it is (modulo 2^32). Anything else is hashed from
  // its text, so that fractional seeds do not all collapse to the same integer.
  return typeof seed === 'number' && Number.isInteger(seed) ? seed >>> 0 : hashString(String(seed));
}

/** A deterministic generator of numbers in [0, 1): the same seed gives the same sequence. */
export function createRng(seed: number | string): () => number {
  let state = toSeed(seed);
  // mulberry32
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks `n` distinct items (by position) in random order. The input is not changed. */
export function pickN<T>(items: readonly T[], n: number, rng: () => number): T[] {
  if (!Number.isInteger(n) || n < 0 || n > items.length) {
    throw new RangeError(`cannot pick ${n} of ${items.length} items`);
  }
  const pool = [...items];
  // Partial Fisher-Yates shuffle: settle the first n places only.
  for (let i = 0; i < n; i += 1) {
    const j = i + Math.floor(rng() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}
