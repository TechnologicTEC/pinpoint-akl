import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { deferred, fakeOnline } from '../test/helpers';
import { OnlineNotice } from './OnlineNotice';
import { OnlineProvider } from './OnlineProvider';

const tui = { nickname: 'Tūī' } as Profile;

const renderNotice = (api: OnlineApi | null) =>
  render(
    <OnlineProvider api={api}>
      <OnlineNotice />
    </OnlineProvider>,
  );

const notice = () => screen.queryByTestId('offline-notice');

describe('OnlineNotice', () => {
  it('shows nothing when there is no server', () => {
    renderNotice(null);
    expect(notice()).not.toBeInTheDocument();
  });

  it('shows nothing while connecting, nor once online', async () => {
    const profile = deferred<Profile>();
    renderNotice(fakeOnline({ getProfile: () => profile.promise }));
    expect(notice()).not.toBeInTheDocument();

    await act(async () => profile.resolve(tui));

    expect(notice()).not.toBeInTheDocument();
  });

  it('shows when offline, and Try again connects', async () => {
    const user = userEvent.setup();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(tui);
    renderNotice(fakeOnline({ getProfile }));

    expect(await screen.findByTestId('offline-notice')).toHaveTextContent(
      'Online features are unavailable right now. You can still play: those games stay in this browser.',
    );

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(getProfile).toHaveBeenCalledTimes(2);
    expect(notice()).not.toBeInTheDocument();
  });
});
