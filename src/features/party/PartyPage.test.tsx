import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import type { PartyApi, PartyState } from '../../lib/partyTypes';
import { GameError } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { createServerLink, type ServerLink } from '../../online/serverLink';
import { PartyProvider } from '../../party/context';
import { matchState, overState, rankedGuessing } from '../../party/match/testMatch';
import { fakeApi, fakeOnline, fakeParty, TEST_MAPS } from '../../test/helpers';
import { PartyPage } from './PartyPage';
import { partyState } from './testState';

const signedIn = () =>
  fakeOnline({ getProfile: () => Promise.resolve({ nickname: 'Tūī' } as Profile) });

function renderParty(
  overrides: Partial<PartyApi> = {},
  online: OnlineApi | null = signedIn(),
  link?: ServerLink,
  state?: unknown,
) {
  const api = {
    joinLobby: vi.fn<PartyApi['joinLobby']>(async () => partyState()),
    leaveLobby: vi.fn<PartyApi['leaveLobby']>().mockResolvedValue(undefined),
    ...overrides,
  };
  const router = createMemoryRouter(
    [
      { path: '/party', element: <h1>Start or join</h1> },
      { path: '/party/:code', element: <PartyPage /> },
    ],
    { initialEntries: [{ pathname: '/party/ABC234', state }] },
  );
  render(
    <ApiProvider api={fakeApi({ listMaps: () => Promise.resolve(TEST_MAPS) })}>
      <OnlineProvider api={online} link={link}>
        <PartyProvider api={online && fakeParty(api)}>
          <RouterProvider router={router} />
        </PartyProvider>
      </OnlineProvider>
    </ApiProvider>,
  );
  return { ...api, router, user: userEvent.setup() };
}

describe('PartyPage', () => {
  it('joins the party of the address on arrival and shows its lobby', async () => {
    const { joinLobby } = renderParty();

    expect(await screen.findByTestId('lobby-ready')).toBeInTheDocument();
    expect(joinLobby).toHaveBeenCalledWith('ABC234');
    expect(screen.getAllByTestId('lobby-player')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1, name: 'Party' })).toBeInTheDocument();
    // The page is outside the layout, so it has a header of its own.
    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('link', { name: 'Pinpoint AKL' })).toHaveAttribute('href', '/');
  });

  it('says that it is joining, under the same heading as the lobby', async () => {
    let answer: ((state: PartyState) => void) | null = null;
    renderParty({ joinLobby: () => new Promise((resolve) => (answer = resolve)) });

    expect(await screen.findByText('Joining the party…')).toHaveAttribute('role', 'status');
    const heading = screen.getByRole('heading', { level: 1, name: 'Party' });
    // The page says it is joining while it signs in, before it has asked to join.
    await waitFor(() => expect(answer).not.toBeNull());

    await act(async () => answer?.(partyState()));

    // The same element, so that the focus it was given stays.
    expect(screen.getByRole('heading', { level: 1 })).toBe(heading);
    expect(screen.getByTestId('lobby-ready')).toBeInTheDocument();
  });

  it('says that an opponent was found when the ranked queue has opened it, not that it is a party', async () => {
    renderParty({ joinLobby: () => new Promise(() => {}) }, undefined, undefined, { found: true });

    const words = 'Opponent found. Starting your match…';
    expect(await screen.findByText(words)).toHaveAttribute('role', 'status');
    expect(screen.getByRole('heading', { level: 1, name: 'Ranked duel' })).toBeInTheDocument();
    expect(screen.queryByText(/party/i)).not.toBeInTheDocument();
  });

  it.each([
    ['unknown_lobby', 'No party has that code. Check it with whoever invited you.'],
    ['lobby_full', 'That party is full.'],
  ] as const)('explains %s and links back to the party page', async (code, text) => {
    const { router, user } = renderParty({
      joinLobby: () => Promise.reject(new GameError(code)),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Start or join a party' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/party'));
  });

  it('offers to try again when the server could not be reached', async () => {
    const joinLobby = vi
      .fn<PartyApi['joinLobby']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(partyState());
    const { user } = renderParty({ joinLobby });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The game server can’t be reached. Check your connection.',
    );
    expect(screen.getByRole('link', { name: 'Start or join a party' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('lobby-ready')).toBeInTheDocument();
    expect(joinLobby).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['there is a match', partyState({ lobby: { status: 'in_match' }, match: matchState() })],
    ['a finished match is still there', partyState({ match: overState() })],
    ['the lobby is not open', partyState({ lobby: { status: 'in_match' } })],
  ])('shows the match screen in place of the lobby when %s', async (_, state) => {
    renderParty({ joinLobby: async () => state });

    expect(await screen.findByTestId('match-screen')).not.toHaveAttribute('inert');
    expect(screen.queryByTestId('lobby-ready')).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('has a title of its own for a ranked match, and gives the page’s back', async () => {
    document.title = 'Party | Pinpoint AKL';
    let changed: (version: number) => void = () => {};
    renderParty({
      joinLobby: async () =>
        partyState({
          lobby: { status: 'in_match', mode: 'duel', ranked: true },
          match: rankedGuessing(),
        }),
      getState: () => Promise.reject(new GameError('not_in_lobby')),
      subscribe: (_, { onChanged }) => {
        changed = onChanged;
        return () => {};
      },
    });
    await screen.findByRole('heading', { level: 1, name: /^Ranked duel,/ });
    expect(document.title).toBe('Ranked duel | Pinpoint AKL');

    await act(async () => changed(2));
    expect(document.title).toBe('Party | Pinpoint AKL');
  });

  it('leaves the title alone for a party’s match', async () => {
    document.title = 'Party | Pinpoint AKL';
    renderParty({ joinLobby: async () => partyState({ match: matchState() }) });
    await screen.findByTestId('match-screen');
    expect(document.title).toBe('Party | Pinpoint AKL');
  });

  it('puts the focus on the heading when the frame is built again', async () => {
    let changed: (version: number) => void = () => {};
    const { user } = renderParty({
      joinLobby: vi
        .fn<PartyApi['joinLobby']>()
        .mockResolvedValueOnce(partyState({ match: matchState() }))
        .mockResolvedValue(partyState()),
      getState: () => Promise.reject(new GameError('not_in_lobby')),
      subscribe: (_, { onChanged }) => {
        changed = onChanged;
        return () => {};
      },
    });
    await screen.findByTestId('match-round');
    await act(async () => changed(2)); // out of the party, from another tab say
    expect(screen.getByRole('heading', { level: 1, name: 'Party' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('lobby-ready')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Party' })).toHaveFocus();
  });

  it('makes the panorama once for a party, whatever is played after it', async () => {
    let changed: (version: number) => void = () => {};
    const { user } = renderParty({
      joinLobby: async () => partyState({ match: matchState() }),
      getState: async () => partyState({ lobby: { version: 2 }, match: overState() }),
      subscribe: (_, { onChanged }) => {
        changed = onChanged;
        return () => {};
      },
      rematch: async () => partyState({ lobby: { version: 3 } }),
      startMatch: async () =>
        partyState({ lobby: { version: 4 }, match: matchState({ matchId: 'm2' }) }),
    });
    const panorama = await screen.findByTestId('mock-pano');

    // The match ends only once its screen is there: the screen is loaded lazily.
    act(() => changed(2));
    await user.click(await screen.findByTestId('match-rematch'));
    await user.click(await screen.findByTestId('lobby-start'));

    await waitFor(() => expect(screen.getByTestId('match-screen')).not.toHaveAttribute('inert'));
    expect(screen.queryByTestId('lobby-start')).not.toBeInTheDocument();
    expect(screen.getByTestId('mock-pano')).toBe(panorama);
    expect(panorama.dataset.target).toBe('{"panoId":"m2-pano1"}');
  });

  it('makes no panorama for a party that is waiting in its lobby', async () => {
    renderParty();
    await screen.findByTestId('lobby-ready');
    expect(screen.queryByTestId('match-screen')).not.toBeInTheDocument();
  });

  it('leaves the party and goes back to the party page', async () => {
    const { leaveLobby, router, user } = renderParty();

    await user.click(await screen.findByTestId('lobby-leave'));

    await waitFor(() => expect(router.state.location.pathname).toBe('/party'));
    expect(leaveLobby).toHaveBeenCalledWith('l1');
  });

  it('needs the server', () => {
    const { joinLobby } = renderParty({}, null);

    expect(screen.getByRole('heading', { level: 1, name: 'Party' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
    expect(joinLobby).not.toHaveBeenCalled();
  });

  it('keeps the lobby on the page when another call finds the server lost', async () => {
    const link = createServerLink();
    const { joinLobby } = renderParty({}, signedIn(), link);
    await screen.findByTestId('lobby-ready');

    act(() => link.report(false));

    expect(screen.getByTestId('lobby-ready')).toBeInTheDocument();
    expect(screen.queryByTestId('online-required')).not.toBeInTheDocument();
    expect(joinLobby).toHaveBeenCalledOnce();
  });
});
