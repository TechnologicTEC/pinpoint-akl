import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { colourFor, indexOfPlayer, mapColourFor } from './playerColours';
import { matchState } from './testMatch';

// Vitest gives an imported stylesheet no content.
const theme = readFileSync('src/ui/theme.css', 'utf8');
const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7];

describe('the colours of the players', () => {
  afterEach(() => document.documentElement.removeAttribute('style'));

  it('are eight tokens of the theme, which come round again', () => {
    const tokens = EIGHT.map(colourFor);

    expect(new Set(tokens).size).toBe(8);
    expect(colourFor(8)).toBe(tokens[0]);
    expect(colourFor(9)).toBe(tokens[1]);
    for (const token of tokens) {
      const name = /^var\((--color-[\w-]+)\)$/.exec(token)?.[1];
      expect(theme).toContain(`${name}:`);
    }
  });

  it('are given to a map as values, since Google’s cannot read a token', () => {
    document.documentElement.style.setProperty('--color-player-2', ' #0b7a75');
    expect(mapColourFor(1)).toBe('#0b7a75');
  });

  it('go by the order of the match’s players', () => {
    expect(indexOfPlayer(matchState(), 'p3')).toBe(2);
  });
});
