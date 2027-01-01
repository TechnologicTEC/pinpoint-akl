import { describe, expect, it } from 'vitest';
import { camelize, snakeize } from './camelize';

describe('camelize', () => {
  it('renames the keys of objects at every depth, inside arrays too', () => {
    expect(
      camelize({
        game_id: 'g',
        map: { scale_m: 1, location_count: 2 },
        new_badges: [{ awarded_at: null }],
        round_scores: [1, 2],
      }),
    ).toEqual({
      gameId: 'g',
      map: { scaleM: 1, locationCount: 2 },
      newBadges: [{ awardedAt: null }],
      roundScores: [1, 2],
    });
  });

  it('leaves scalars, arrays of scalars and string values as they are', () => {
    expect(camelize('server_unavailable')).toBe('server_unavailable');
    expect(camelize(3)).toBe(3);
    expect(camelize(true)).toBe(true);
    expect(camelize(null)).toBeNull();
    expect(camelize(undefined)).toBeUndefined();
    expect(camelize(['a_b', 1, null])).toEqual(['a_b', 1, null]);
    expect(camelize({ slug: 'a_b' })).toEqual({ slug: 'a_b' });
  });

  it('keeps the map slugs that are the keys of verified_by_map', () => {
    expect(camelize({ verified_by_map: { 'city-centre': 3, 'north-shore': 4 } })).toEqual({
      verifiedByMap: { 'city-centre': 3, 'north-shore': 4 },
    });
  });
});

describe('snakeize', () => {
  it('renames the keys of objects at every depth, inside arrays too', () => {
    expect(snakeize({ timeLimitS: 30, rows: [{ extId: 1, panoId: null }] })).toEqual({
      time_limit_s: 30,
      rows: [{ ext_id: 1, pano_id: null }],
    });
  });

  it('leaves scalars and values as they are', () => {
    expect(snakeize('panoId')).toBe('panoId');
    expect(snakeize(null)).toBeNull();
    expect(snakeize([1, 'aB'])).toEqual([1, 'aB']);
  });
});
