import { describe, expect, it, vi } from 'vitest';
import { readGoogleReturn, takeGoogleReturn } from './googleReturn';

const ALREADY = '?error=server_error&error_code=identity_already_exists';

describe('readGoogleReturn', () => {
  it.each([
    ['?code=abc', '', { code: 'abc' }],
    ['?error=access_denied', '', { error: 'access_denied' }],
    [ALREADY, ALREADY.replace('?', '#'), { error: 'identity_already_exists' }],
    // With a code of its own, 'access_denied' is the server's refusal and not the player's.
    ['', '#error=access_denied&error_code=x', { error: 'x' }],
    ['', '#error=access_denied', { error: 'access_denied' }],
    ['?error=server_error&error_code=', '', { error: 'server_error' }],
    ['?code=', '', null],
    ['', '', null],
    ['', '#/profile', null],
    ['?map=abcd2345', '#/play', null],
  ])('reads %s%s', (search, hash, expected) => {
    expect(readGoogleReturn({ search, hash })).toEqual(expected);
  });
});

describe('takeGoogleReturn', () => {
  it('cleans the address at once, and leaves the player on their profile', () => {
    const replaceState = vi.fn();
    const location = { pathname: '/pinpoint-akl/', search: '?code=abc', hash: '' };

    expect(takeGoogleReturn(location, { replaceState })).toEqual({ code: 'abc' });

    expect(replaceState.mock.calls).toEqual([[null, '', '/pinpoint-akl/#/profile']]);
  });

  it('leaves any other address alone', () => {
    const replaceState = vi.fn();
    const location = { pathname: '/', search: '?map=abcd2345', hash: '#/play' };

    expect(takeGoogleReturn(location, { replaceState })).toBeNull();

    expect(replaceState).not.toHaveBeenCalled();
  });
});
