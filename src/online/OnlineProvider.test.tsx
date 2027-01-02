import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { deferred, fakeOnline } from '../test/helpers';
import { OnlineProvider, useOnline } from './OnlineProvider';
import { createServerLink } from './serverLink';

// Only the nickname is read here.
const tui = { nickname: 'Tūī' } as Profile;
const weka = { nickname: 'Weka' } as Profile;

function renderOnline(api: OnlineApi | null, link = createServerLink()) {
  return renderHook(useOnline, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <OnlineProvider api={api} link={link}>
        {children}
      </OnlineProvider>
    ),
  });
}

async function renderConnected(
  getProfile: OnlineApi['getProfile'],
  link?: ReturnType<typeof createServerLink>,
) {
  const rendered = renderOnline(fakeOnline({ getProfile }), link);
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
    await waitFor(() =>
      expect(result.current).toMatchObject({ status: 'offline', retrying: false }),
    );

    act(() => result.current.retry());
    expect(result.current).toMatchObject({ status: 'offline', retrying: true });

    await act(async () => second.resolve(tui));
    expect(result.current).toMatchObject({ status: 'online', profile: tui });
  });

  it('a retry that fails leaves it offline, to be tried again', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValue(new GameError('server_unavailable'));
    const { result } = renderOnline(fakeOnline({ getProfile }));
    await waitFor(() => expect(result.current.status).toBe('offline'));

    await act(async () => result.current.retry());

    expect(result.current).toMatchObject({ status: 'offline', retrying: false });
    expect(getProfile).toHaveBeenCalledTimes(2);
  });

  it('goes offline when another call finds the server lost, and back online when one is answered', async () => {
    const link = createServerLink();
    const getProfile = vi.fn<OnlineApi['getProfile']>().mockResolvedValue(tui);
    const { result } = await renderConnected(getProfile, link);

    act(() => link.report(false));
    expect(result.current).toMatchObject({ status: 'offline', retrying: false });
    expect(getProfile).toHaveBeenCalledTimes(1);

    await act(async () => link.report(true));
    expect(result.current).toMatchObject({ status: 'online', profile: tui });
    expect(getProfile).toHaveBeenCalledTimes(2);

    await act(async () => link.report(true)); // nothing to do
    expect(getProfile).toHaveBeenCalledTimes(2);
  });

  it('says so when it cannot connect', async () => {
    const link = createServerLink();
    const heard = vi.fn();
    link.subscribe(heard);
    const { result } = renderOnline(
      fakeOnline({ getProfile: () => Promise.reject(new GameError('server_unavailable')) }),
      link,
    );
    await waitFor(() => expect(result.current.status).toBe('offline'));

    expect(heard.mock.calls).toEqual([[false]]);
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

  it('a new guest in place of a rejected session refreshes the profile, until it is unmounted', async () => {
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockResolvedValueOnce(tui)
      .mockResolvedValue(weka);
    const listeners = new Set<() => void>();
    const watchNewPlayer = (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    };
    const api = fakeOnline({ getProfile });
    const { result, unmount } = renderHook(useOnline, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <OnlineProvider api={api} watchNewPlayer={watchNewPlayer}>
          {children}
        </OnlineProvider>
      ),
    });
    await waitFor(() => expect(nickname(result.current)).toBe('Tūī'));

    await act(async () => listeners.forEach((tell) => tell()));

    expect(nickname(result.current)).toBe('Weka');
    expect(getProfile).toHaveBeenCalledTimes(2);
    unmount();
    expect(listeners.size).toBe(0);
  });
});
