import { expect, it } from 'vitest';

const components = import.meta.glob<string>('../**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

// The theme turns Tailwind's own colours off, so a class that names one makes no CSS at all, and
// nothing else says so.
const DEFAULT_COLOUR =
  /\b(?:bg|text|border|outline|ring|fill|stroke|divide|decoration|from|via|to)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/g;

it('has every component take its colours from the theme', () => {
  expect(Object.keys(components).length).toBeGreaterThan(20);
  const strays = Object.entries(components).flatMap(([path, source]) =>
    [...source.matchAll(DEFAULT_COLOUR)].map(([name]) => `${path}: ${name}`),
  );
  expect(strays).toEqual([]);
});
