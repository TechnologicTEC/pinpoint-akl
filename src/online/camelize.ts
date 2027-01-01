// The server names keys in snake_case and the client in camelCase. Every object key is renamed,
// including the keys that are data, as in `verified_by_map`: those are map slugs such as
// 'city-centre' and 'north-shore', which have no underscore and so come through unchanged.

function renameKeys(value: unknown, rename: (key: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => renameKeys(item, rename));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [rename(key), renameKeys(item, rename)]),
  );
}

const toCamel = (key: string) =>
  key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const toSnake = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** What the server sent, with camelCase keys. The caller says what shape that is. */
export function camelize<T>(value: unknown): T {
  return renameKeys(value, toCamel) as T;
}

/** The reverse, for arguments that are objects. */
export function snakeize(value: unknown): unknown {
  return renameKeys(value, toSnake);
}
