import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { ChallengeInfo, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameSettings, type MapInfo } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { ChallengeButton } from './ChallengeButton';

const map: MapInfo = { ...TEST_MAPS[2], online: true };
const settings: GameSettings = { movement: 'nomove', timeLimitS: 60, rounds: 5 };
const made = { slug: 'abcd2345' } as ChallengeInfo;

function renderButton(overrides: Partial<OnlineApi> | null = {}, chosen: MapInfo = map) {
  const online =
    overrides &&
    fakeOnline({
      getProfile: () => Promise.resolve({ nickname: 'Tūī' } as Profile),
      createChallenge: vi.fn<OnlineApi['createChallenge']>().mockResolvedValue(made),
      ...overrides,
    });
  const router = createMemoryRouter(
    [
      { path: '/', element: <h1>Home page</h1> },
      { path: '/play', element: <ChallengeButton map={chosen} settings={settings} /> },
      { path: '/c/:slug', element: <h1>Challenge page</h1> },
    ],
    { initialEntries: ['/play'] },
  );
  render(
    <OnlineProvider api={online}>
      <RouterProvider router={router} />
    </OnlineProvider>,
  );
  return { online, router, user: userEvent.setup() };
}

describe('ChallengeButton', () => {
  it('makes a challenge from the map and settings and opens its page', async () => {
    const { online, router, user } = renderButton();

    const button = await screen.findByTestId('challenge-create');
    expect(button).toHaveAccessibleName('Challenge a friend');
    await user.click(button);

    expect(online!.createChallenge).toHaveBeenCalledExactlyOnceWith('central', settings);
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/abcd2345'));
  });

  it.each([
    ['there is no server', null],
    [
      'the server cannot be reached',
      { getProfile: () => Promise.reject(new GameError('server_unavailable')) },
    ],
    ['the server has not answered yet', { getProfile: () => new Promise<Profile>(() => {}) }],
  ])('is not shown while %s', async (_when, overrides) => {
    renderButton(overrides);
    await act(async () => {});

    expect(screen.queryByTestId('challenge-create')).not.toBeInTheDocument();
  });

  it('is not shown for a map that is not online', async () => {
    renderButton({}, { ...map, online: false });
    await act(async () => {});

    expect(screen.queryByTestId('challenge-create')).not.toBeInTheDocument();
  });

  it('is busy while the challenge is being made, and makes only one', async () => {
    const pending = deferred<ChallengeInfo>();
    const createChallenge = vi
      .fn<OnlineApi['createChallenge']>()
      .mockReturnValue(pending.promise);
    const { user } = renderButton({ createChallenge });
    const button = await screen.findByTestId('challenge-create');

    await user.dblClick(button);

    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(createChallenge).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['rate_limited', 'That’s enough challenges for today. Try again tomorrow.'],
    [
      'server_full',
      'The game server is full right now. You can still play a solo game on an official map.',
    ],
    ['server_unavailable', 'The challenge wasn’t made. Try again.'],
  ] as const)('says what went wrong on %s, and stays usable', async (code, message) => {
    const createChallenge = vi
      .fn<OnlineApi['createChallenge']>()
      .mockRejectedValueOnce(new GameError(code))
      .mockResolvedValue(made);
    const { router, user } = renderButton({ createChallenge });
    const button = await screen.findByTestId('challenge-create');

    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(button).not.toHaveAttribute('aria-busy');
    expect(router.state.location.pathname).toBe('/play');

    await user.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/abcd2345'));
  });

  it('does not open a challenge made after the player has left the page', async () => {
    const pending = deferred<ChallengeInfo>();
    const { router, user } = renderButton({ createChallenge: () => pending.promise });
    await user.click(await screen.findByTestId('challenge-create'));

    await act(() => router.navigate('/'));
    await act(async () => pending.resolve(made));

    expect(router.state.location.pathname).toBe('/');
  });
});
