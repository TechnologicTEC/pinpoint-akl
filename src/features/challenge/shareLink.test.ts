import { afterEach, describe, expect, it } from 'vitest';
import { shareLink } from './shareLink';

describe('shareLink', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('is the address of this copy of the site up to the #, then the challenge', () => {
    window.history.replaceState(null, '', '/pinpoint-akl/?from=home#/play');

    expect(shareLink('abcd2345')).toBe(
      `${window.location.origin}/pinpoint-akl/?from=home#/c/abcd2345`,
    );
  });

  it('adds the # when the address has none yet', () => {
    window.history.replaceState(null, '', '/pinpoint-akl/');

    expect(shareLink('abcd2345')).toBe(`${window.location.origin}/pinpoint-akl/#/c/abcd2345`);
  });
});
