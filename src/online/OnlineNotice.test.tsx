import { act, render, screen, waitFor } from '@testing-library/react';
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
      <h1>Page</h1>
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

  it('keeps the button in place and busy while it connects, and keeps the focus there on a failure', async () => {
    const user = userEvent.setup();
    const second = deferred<Profile>();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockReturnValueOnce(second.promise);
    renderNotice(fakeOnline({ getProfile }));
    const button = await screen.findByRole('button', { name: 'Try again' });

    await user.click(button);

    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveTextContent('Connecting…');
    expect(button).toHaveFocus();

    await act(async () => second.reject(new GameError('server_unavailable')));

    expect(button).toHaveTextContent(/^Try again$/);
    expect(button).toHaveFocus();
  });

  it('moves the focus to the heading of the page once connected', async () => {
    const user = userEvent.setup();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(tui);
    renderNotice(fakeOnline({ getProfile }));

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  });
});
