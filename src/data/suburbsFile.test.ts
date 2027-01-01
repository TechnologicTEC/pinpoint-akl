// @vitest-environment node
import { describe, expect, it } from 'vitest';
import suburbsText from '../../data/geo/suburbs.geojson?raw';

type SuburbFile = {
  type: string;
  features: {
    type: string;
    properties: { id: unknown; name: unknown; kind: unknown; aliases: unknown };
    geometry: { type: string };
  }[];
};

const suburbs = JSON.parse(suburbsText) as SuburbFile;

describe('data/geo/suburbs.geojson', () => {
  it('is a feature collection of at least 280 polygons', () => {
    expect(suburbs.type).toBe('FeatureCollection');
    expect(suburbs.features.length).toBeGreaterThanOrEqual(280);
    for (const feature of suburbs.features) {
      expect(feature.type).toBe('Feature');
      expect(['Polygon', 'MultiPolygon']).toContain(feature.geometry.type);
    }
  });

  it('gives every feature a unique id', () => {
    const ids = suburbs.features.map((feature) => feature.properties.id);
    for (const id of ids) {
      expect(id).toEqual(expect.stringMatching(/\S/));
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every feature a name, a kind and a list of aliases', () => {
    for (const { properties } of suburbs.features) {
      expect(properties.name).toEqual(expect.stringMatching(/\S/));
      expect(['suburb', 'locality', 'island']).toContain(properties.kind);
      expect(Array.isArray(properties.aliases)).toBe(true);
      for (const alias of properties.aliases as unknown[]) {
        expect(alias).toEqual(expect.stringMatching(/^\S(.*\S)?$/));
      }
    }
  });

  it.each(['Ponsonby', 'Takapuna', 'Henderson', 'Howick', 'Ōtāhuhu', 'Oneroa'])(
    'includes %s',
    (name) => {
      expect(suburbs.features.map((feature) => feature.properties.name)).toContain(name);
    },
  );
});
