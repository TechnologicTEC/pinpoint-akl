import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { fakeOnline } from '../test/helpers';
import { OnlineProvider } from './OnlineProvider';
import { RequireOnline } from './RequireOnline';

const tui = { nickname: 'Tūī' } as Profile;

function renderGate(api: OnlineApi | null) {
  return render(
    <MemoryRouter>
      <OnlineProvider api={api}>
        <RequireOnline>
          {(given, profile) => (
            <p>
              {profile.nickname} is {given === api ? 'connected' : 'lost'}
            </p>
          )}
        </RequireOnline>
      </OnlineProvider>
    </MemoryRouter>,
  );
}

describe('RequireOnline', () => {
  it('shows its children, with the api and the profile, once online', async () => {
    renderGate(fakeOnline({ getProfile: () => Promise.resolve(tui) }));

    expect(await screen.findByText('Tūī is connected')).toBeInTheDocument();
    expect(screen.queryByTestId('online-required')).not.toBeInTheDocument();
  });

  it('says it is connecting until the server answers', () => {
    renderGate(fakeOnline({ getProfile: () => new Promise(() => {}) }));

    expect(screen.getByRole('status')).toHaveTextContent('Connecting…');
    expect(screen.queryByTestId('online-required')).not.toBeInTheDocument();
  });

  it('shows the panel offline, with Try again and a way to a solo game', async () => {
    const user = userEvent.setup();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(tui);
    renderGate(fakeOnline({ getProfile }));

    const panel = await screen.findByTestId('online-required');
    expect(panel).toHaveTextContent(/needs the game server/);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/play');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Tūī is connected')).toBeInTheDocument();
  });

  it('shows the panel without the button when there is no server', () => {
    renderGate(null);

    expect(screen.getByTestId('online-required')).toHaveTextContent(/needs the game server/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/play');
  });
});
