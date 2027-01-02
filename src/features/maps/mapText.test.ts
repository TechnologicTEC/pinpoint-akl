import { describe, expect, it } from 'vitest';
import { GameError } from '../../lib/types';
import {
  findTextProblem,
  likeCount,
  mapErrorText,
  mapLink,
  placeCount,
  playedBy,
  publishBlocker,
  refusedTextProblem,
  tidyText,
} from './mapText';
import { mapPlace, mapPlaces } from './testMaps';

describe('tidyText', () => {
  it('leaves single spaces, and straightens the apostrophes that phones type', () => {
    expect(tidyText('  Māngere’s \n  Corners ')).toBe("Māngere's Corners");
  });
});

describe('findTextProblem', () => {
  it.each(["Māngere's Corners", 'Bays & Beaches', 'St. Heliers - Kohi', 'abc', 'x'.repeat(40)])(
    'finds nothing wrong with the name "%s"',
    (name) => {
      expect(findTextProblem({ name, description: '' })).toBeNull();
    },
  );

  it.each(['', 'ab', 'x'.repeat(41), 'Emoji 😀', 'Half/half'])(
    'puts the name "%s" down to the name',
    (name) => {
      expect(findTextProblem({ name, description: '' })?.field).toBe('name');
    },
  );

  it.each(['x'.repeat(141), 'See https://example.com'])(
    'puts the description "%s" down to the description',
    (description) => {
      expect(findTextProblem({ name: 'Bays', description })?.field).toBe('description');
    },
  );
});

describe('refusedTextProblem', () => {
  const saved = { name: 'Bays', description: 'By the sea.' };

  it.each([
    ['the name, when there is no description', { name: 'Rude', description: '' }, null, 'name'],
    ['the name, when only it changed', { ...saved, name: 'Rude' }, saved, 'name'],
    [
      'the description, when only it changed',
      { ...saved, description: 'Rude' },
      saved,
      'description',
    ],
    ['the name, when it may be either', { name: 'Rude', description: 'Rude' }, saved, 'name'],
  ] as const)('is about %s', (_what, sent, before, field) => {
    expect(refusedTextProblem(sent, before).field).toBe(field);
  });

  it('says that it may be either when it may', () => {
    const { text } = refusedTextProblem({ name: 'Rude', description: 'Rude' }, null);
    expect(text).toMatch(/name or the description/);
  });
});

describe('counts', () => {
  it.each([
    [placeCount(1), '1 place'],
    [placeCount(1200), '1,200 places'],
    [playedBy(0), 'Not played yet'],
    [playedBy(1), 'Played by 1 player'],
    [playedBy(12), 'Played by 12 players'],
    [likeCount(1), '1 like'],
    [likeCount(0), '0 likes'],
  ])('writes "%s"', (text, expected) => {
    expect(text).toBe(expected);
  });
});

describe('publishBlocker', () => {
  it.each([
    [0, 'A map needs five working places before it can be published: 5 more to go.'],
    [4, 'A map needs five working places before it can be published: 1 more to go.'],
    [5, null],
  ])('with %i places says %s', (count, text) => {
    expect(publishBlocker(mapPlaces(count))).toBe(text);
  });

  it('does not count a stale place', () => {
    const places = [...mapPlaces(4), mapPlace(5, { stale: true })];
    expect(publishBlocker(places)).toMatch(/1 more to go/);
  });
});

it('links to the picker with the map chosen', () => {
  expect(mapLink('abcd2345')).toBe(`${window.location.href.split('#')[0]}#/play?map=abcd2345`);
});

it.each([
  [new GameError('place_too_close'), /within 30 m of another place/],
  [new GameError('server_unavailable'), /can’t be reached/],
  [new Error('?'), /didn’t work/],
])('explains %s', (error, text) => {
  expect(mapErrorText(error)).toMatch(text);
});
