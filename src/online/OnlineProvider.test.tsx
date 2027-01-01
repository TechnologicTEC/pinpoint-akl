import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { deferred, fakeOnline } from '../test/helpers';
import { OnlineProvider, useOnline } from './OnlineProvider';

// Only the nickname is read here.
const tui = { nickname: 'Tūī' } as Profile;
const weka = { nickname: 'Weka' } as Profile;

function renderOnline(api: OnlineApi | null) {
  return renderHook(useOnline, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <OnlineProvider api={api}>{children}</OnlineProvider>
    ),
  });
}

async function renderConnected(getProfile: OnlineApi['getProfile']) {
  const rendered = renderOnline(fakeOnline({ getProfile }));
  await waitFor(() => expect(rendered.result.current.status).toBe('online'));
  return rendered;
}

const nickname = (state: ReturnType<typeof useOnline>) =>
  state.status === 'online' ? state.profile.nickname : null;

describe('OnlineProvider', () => {
  it('with no api the status is off and nothing is fetched', () => {
    const { result } = renderOnline(null);
    expect(result.current.status).toBe('off');

    act(() => {
      result.current.retry();
      result.current.refreshProfile();
      result.current.setProfile(tui);
    });
    expect(result.current.status).toBe('off');
  });

  it('the status goes connecting, then online with the profile', async () => {
    const profile = deferred<Profile>();
    const api = fakeOnline({ getProfile: () => profile.promise });
    const { result } = renderOnline(api);
    expect(result.current.status).toBe('connecting');

    await act(async () => profile.resolve(tui));

    expect(result.current).toMatchObject({ status: 'online', api, profile: tui });
  });

  it.each([
    ['server_unavailable', new GameError('server_unavailable')],
    ['any other failure', new Error('boom')],
  ])('a failing getProfile (%s) gives offline; retry() connects', async (_, failure) => {
    const second = deferred<Profile>();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(failure)
      .mockReturnValueOnce(second.promise);
    const { result } = renderOnline(fakeOnline({ getProfile }));
    await waitFor(() => expect(result.current.status).toBe('offline'));

    act(() => result.current.retry());
    expect(result.current.status).toBe('connecting');

    await act(async () => second.resolve(tui));
    expect(result.current).toMatchObject({ status: 'online', profile: tui });
  });

  it('setProfile() replaces the profile without asking the server', async () => {
    const getProfile = vi.fn<OnlineApi['getProfile']>().mockResolvedValue(tui);
    const { result } = await renderConnected(getProfile);

    act(() => result.current.setProfile(weka));

    expect(nickname(result.current)).toBe('Weka');
    expect(getProfile).toHaveBeenCalledTimes(1);
  });

  it('refreshProfile() fetches the profile again while staying online', async () => {
    const second = deferred<Profile>();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(tui)
      .mockReturnValueOnce(second.promise);
    const { result } = await renderConnected(getProfile);

    act(() => result.current.refreshProfile());
    expect(nickname(result.current)).toBe('Tūī');

    await act(async () => second.resolve(weka));
    expect(nickname(result.current)).toBe('Weka');
  });

  it('a refresh that fails keeps the profile it has', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(tui)
      .mockRejectedValueOnce(new GameError('server_unavailable'));
    const { result } = await renderConnected(getProfile);

    await act(async () => result.current.refreshProfile());

    expect(nickname(result.current)).toBe('Tūī');
  });

  it('a refresh that answers late does not undo a newer profile', async () => {
    const slow = deferred<Profile>();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(tui)
      .mockReturnValueOnce(slow.promise);
    const { result } = await renderConnected(getProfile);

    act(() => result.current.refreshProfile());
    act(() => result.current.setProfile(weka));
    await act(async () => slow.resolve(tui));

    expect(nickname(result.current)).toBe('Weka');
  });
});
