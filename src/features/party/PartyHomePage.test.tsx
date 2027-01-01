import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import type { PartyApi, PartyState } from '../../lib/partyTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { PartyProvider } from '../../party/context';
import { deferred, fakeOnline, fakeParty } from '../../test/helpers';
import { PartyHomePage } from './PartyHomePage';
import { partyState } from './testState';

const signedIn = () =>
  fakeOnline({ getProfile: () => Promise.resolve({ nickname: 'Tūī' } as Profile) });

function renderHome(overrides: Partial<PartyApi> = {}, online: OnlineApi | null = signedIn()) {
  const router = createMemoryRouter(
    [
      { path: '/party', element: <PartyHomePage /> },
      { path: '/party/:code', element: <h1>Lobby</h1> },
    ],
    { initialEntries: ['/party'] },
  );
  render(
    <OnlineProvider api={online}>
      <PartyProvider api={online && fakeParty(overrides)}>
        <RouterProvider router={router} />
      </PartyProvider>
    </OnlineProvider>,
  );
  return { router, user: userEvent.setup() };
}

const path = (router: ReturnType<typeof renderHome>['router']) => router.state.location.pathname;

describe('PartyHomePage', () => {
  it('needs the server', () => {
    renderHome({}, null);

    expect(screen.getByRole('heading', { level: 1, name: 'Party' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
    expect(screen.queryByTestId('party-create')).not.toBeInTheDocument();
    expect(screen.queryByTestId('party-code')).not.toBeInTheDocument();
  });

  it('starts a Live Classic party on All Auckland with the default settings, and opens it', async () => {
    const createLobby = vi.fn<PartyApi['createLobby']>().mockResolvedValue(partyState());
    const { router, user } = renderHome({ createLobby });

    const create = await screen.findByTestId('party-create');
    expect(create).toHaveAccessibleName('Start a party');
    await user.click(create);

    expect(createLobby).toHaveBeenCalledExactlyOnceWith('classic', 'auckland', {
      movement: 'move',
      timeLimitS: 90,
      rounds: 5,
    });
    await waitFor(() => expect(path(router)).toBe('/party/ABC234'));
  });

  it('makes one party however often the button is pressed', async () => {
    const made = deferred<PartyState>();
    const createLobby = vi.fn<PartyApi['createLobby']>(() => made.promise);
    const { user } = renderHome({ createLobby });

    await user.dblClick(await screen.findByTestId('party-create'));

    expect(createLobby).toHaveBeenCalledOnce();
    expect(screen.getByTestId('party-create')).toHaveAttribute('aria-busy', 'true');
  });

  it.each([
    ['rate_limited', 'That’s enough parties for today. Try again tomorrow.'],
    ['no_locations', 'That map isn’t ready for online play yet.'],
    ['server_unavailable', 'The game server can’t be reached. Check your connection.'],
  ] as const)('says why no party was made: %s', async (code, text) => {
    const { router, user } = renderHome({
      createLobby: () => Promise.reject(new GameError(code)),
    });

    await user.click(await screen.findByTestId('party-create'));

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(path(router)).toBe('/party');
    expect(screen.getByTestId('party-create')).not.toHaveAttribute('aria-busy');
  });

  it('upper-cases the code as it is typed, ignores spaces and stops at six characters', async () => {
    const { user } = renderHome();
    const field = await screen.findByTestId('party-code');
    expect(field).toHaveAccessibleName('Party code');

    await user.type(field, 'ab c');
    expect(field).toHaveValue('ABC');

    await user.type(field, ' 23 4xyz');
    expect(field).toHaveValue('ABC234');

    await user.clear(field);
    await user.click(field);
    await user.paste('  abc 234 ');
    expect(field).toHaveValue('ABC234');
  });

  it.each([
    [
      'its button',
      (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByTestId('party-join')),
    ],
    ['Enter', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Enter}')],
  ])('opens the party of the code with %s', async (_, submit) => {
    const { router, user } = renderHome();
    await user.type(await screen.findByTestId('party-code'), 'abc234');

    await submit(user);

    await waitFor(() => expect(path(router)).toBe('/party/ABC234'));
  });

  it('asks for all six characters before it goes anywhere', async () => {
    const { router, user } = renderHome();
    const field = await screen.findByTestId('party-code');
    await user.type(field, 'abc');

    await user.click(screen.getByTestId('party-join'));
    await act(async () => {});

    expect(screen.getByRole('alert')).toHaveTextContent('A party code has six characters.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('A party code has six characters.');
    expect(path(router)).toBe('/party');

    await user.type(field, '2');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
