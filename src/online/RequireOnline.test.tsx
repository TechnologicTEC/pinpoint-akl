import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { deferred, fakeOnline } from '../test/helpers';
import { OnlineProvider } from './OnlineProvider';
import { RequireOnline } from './RequireOnline';

const tui = { nickname: 'Tūī' } as Profile; // as a server from before Phase 4 says it

function renderGate(api: OnlineApi | null) {
  return render(
    <MemoryRouter>
      <OnlineProvider api={api}>
        <h1>Page</h1>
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
  it('a page of Phase 4 is not available yet on a server from before', async () => {
    const page = vi.fn(() => null);
    render(
      <MemoryRouter>
        <OnlineProvider api={fakeOnline({ getProfile: () => Promise.resolve(tui) })}>
          <RequireOnline phase4>{page}</RequireOnline>
        </OnlineProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('online-required')).toHaveTextContent(
      'This isn’t available yet. Check back soon.',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/play');
    expect(page).not.toHaveBeenCalled();
  });

  it('and opens where the server has it', async () => {
    const getProfile = () => Promise.resolve({ ...tui, rating: 1_000 });
    render(
      <MemoryRouter>
        <OnlineProvider api={fakeOnline({ getProfile })}>
          <RequireOnline phase4>{() => <p>The page</p>}</RequireOnline>
        </OnlineProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('The page')).toBeInTheDocument();
  });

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

  it('keeps the button in place and busy while it connects, and keeps the focus there on a failure', async () => {
    const user = userEvent.setup();
    const second = deferred<Profile>();
    const getProfile = vi
      .fn<OnlineApi['getProfile']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockReturnValueOnce(second.promise);
    renderGate(fakeOnline({ getProfile }));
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
    renderGate(fakeOnline({ getProfile }));

    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  });
});
