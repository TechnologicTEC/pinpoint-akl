// @vitest-environment node
import { describe, expect, it } from 'vitest';
import suburbsText from '../../../data/geo/suburbs.geojson?raw';
import { matchSuburb } from './search';
import type { SuburbFeature } from './suburbShapes';

const suburbs = (JSON.parse(suburbsText) as { features: SuburbFeature[] }).features.map(
  ({ properties }) => properties,
);
const found = (text: string) =>
  suburbs.filter((suburb) => matchSuburb(suburb, text)).map(({ name }) => name);

describe('matchSuburb', () => {
  it('“orakei” finds Ōrākei and “newton” finds Auckland Central by its alias', () => {
    expect(found('orakei')).toContain('Ōrākei');
    expect(found('newton')).toContain('Auckland Central');
  });

  it('says which alias it found, and none when the name itself matches', () => {
    const central = suburbs.find(({ name }) => name === 'Auckland Central')!;
    expect(matchSuburb(central, 'newt')).toEqual({ alias: 'Newton' });
    expect(matchSuburb(central, 'central')).toEqual({ alias: null });
    expect(matchSuburb(central, 'ponsonby')).toBeNull();
  });

  it('ignores macrons, case, punctuation and spare spaces on both sides', () => {
    expect(found('  ŌRĀKEI ')).toContain('Ōrākei');
    expect(found('pōnsonby')).toEqual(['Ponsonby']);
    expect(found('te motu a ihenga')).toEqual(['Motuihe Island / Te Motu-a-Ihenga']);
  });

  it('finds everything when nothing is typed', () => {
    expect(found(' ')).toHaveLength(suburbs.length);
  });
});
