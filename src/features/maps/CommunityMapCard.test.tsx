import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { CommunityMap, OnlineApi } from '../../lib/onlineTypes';
import type { PartyApi, PartyState } from '../../lib/partyTypes';
import { GameError } from '../../lib/types';
import { PartyProvider } from '../../party/context';
import { deferred, fakeOnline, fakeParty } from '../../test/helpers';
import { CommunityMapCard } from './CommunityMapCard';
import { mapLink } from './mapText';
import { communityMap, draftMap } from './testMaps';

const LOBBY = { lobby: { code: 'ABC234' } } as PartyState;

function renderCard(
  map: CommunityMap = communityMap(),
  online: Partial<OnlineApi> = {},
  party: Partial<PartyApi> = {},
) {
  const router = createMemoryRouter(
    [
      {
        path: '/maps',
        element: (
          <ul>
            <CommunityMapCard api={fakeOnline(online)} map={map} />
          </ul>
        ),
      },
      { path: '/party/:code', element: <h1>Lobby</h1> },
    ],
    { initialEntries: ['/maps'] },
  );
  render(
    <PartyProvider api={fakeParty(party)}>
      <RouterProvider router={router} />
    </PartyProvider>,
  );
  return { router, user: userEvent.setup() };
}

describe('CommunityMapCard', () => {
  it('shows the name, maker, description, places, players and likes', () => {
    renderCard();

    const card = screen.getByTestId('map-card');
    expect(screen.getByRole('heading', { name: 'Volcano loop' })).toBeInTheDocument();
    for (const text of [
      'by Kererū',
      'Around the cones, bottom to top.',
      '42 places',
      'Played by 12 players',
      '3 likes',
    ]) {
      expect(card).toHaveTextContent(text);
    }
    expect(card.querySelector('svg')).toBeInTheDocument();
  });

  it('names nobody when the maker has gone', () => {
    renderCard(communityMap({ author: null }));
    expect(screen.getByTestId('map-card')).toHaveTextContent('by a past player');
  });

  it('plays on the picker with the map chosen', () => {
    renderCard();
    expect(screen.getByRole('link', { name: 'Play Volcano loop' })).toHaveAttribute(
      'href',
      '/play?map=abcd2345',
    );
  });

  it('makes one Live Classic party on the map, and opens it', async () => {
    const made = deferred<PartyState>();
    const createLobby = vi.fn<PartyApi['createLobby']>(() => made.promise);
    const { router, user } = renderCard(undefined, {}, { createLobby });

    await user.dblClick(screen.getByRole('button', { name: 'Play in a party on Volcano loop' }));
    made.resolve(LOBBY);

    expect(createLobby).toHaveBeenCalledExactlyOnceWith('classic', 'abcd2345', {
      movement: 'move',
      timeLimitS: 90,
      rounds: 5,
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/party/ABC234'));
  });

  it.each([
    ['rate_limited', 'That’s enough parties for today. Try again tomorrow.'],
    ['server_unavailable', 'The game server can’t be reached. Check your connection.'],
  ] as const)('says why there is no party: %s', async (code, message) => {
    const { user } = renderCard(
      undefined,
      {},
      { createLobby: () => Promise.reject(new GameError(code)) },
    );

    await user.click(screen.getByRole('button', { name: /in a party/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('likes the map, and takes the like back', async () => {
    const likeMap = vi
      .fn<OnlineApi['likeMap']>()
      .mockResolvedValueOnce({ likes: 4, liked: true })
      .mockResolvedValueOnce({ likes: 3, liked: false });
    const { user } = renderCard(undefined, { likeMap });
    const like = screen.getByTestId('map-like');
    expect(like).toHaveAccessibleName('Like Volcano loop');
    expect(like).toHaveAttribute('aria-pressed', 'false');

    await user.click(like);
    expect(like).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('4 likes')).toBeInTheDocument();

    await user.click(like);
    expect(like).toHaveAttribute('aria-pressed', 'false');
    expect(likeMap.mock.calls).toEqual([
      ['abcd2345', true],
      ['abcd2345', false],
    ]);
  });

  it('says when a like is not taken, and leaves it as it was', async () => {
    const { user } = renderCard(undefined, {
      likeMap: () => Promise.reject(new GameError('server_unavailable')),
    });

    await user.click(screen.getByTestId('map-like'));

    expect(await screen.findByRole('alert')).toHaveTextContent(/can’t be reached/);
    expect(screen.getByTestId('map-like')).toHaveAttribute('aria-pressed', 'false');
  });

  it('copies the link', async () => {
    const { user } = renderCard();

    await user.click(screen.getByRole('button', { name: 'Copy link to Volcano loop' }));

    expect(await navigator.clipboard.readText()).toBe(mapLink('abcd2345'));
    expect(screen.getByRole('status')).toHaveTextContent('Link copied.');
  });

  it('shows the link in a field when the browser refuses the clipboard', async () => {
    const { user } = renderCard();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));

    await user.click(screen.getByRole('button', { name: /Copy link/ }));

    expect(await screen.findByRole('textbox', { name: 'Map link' })).toHaveValue(
      mapLink('abcd2345'),
    );
  });

  it('offers the maker an edit and no like', () => {
    renderCard(communityMap({ isMine: true }));

    expect(screen.queryByTestId('map-like')).not.toBeInTheDocument();
    expect(screen.getByText('3 likes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit Volcano loop' })).toHaveAttribute(
      'href',
      '/maps/abcd2345/edit',
    );
  });

  it('marks a draft, which can only be edited', () => {
    renderCard(draftMap());

    expect(screen.getByTestId('map-card')).toHaveTextContent('Draft');
    expect(screen.getByRole('link', { name: /Edit/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Play/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says why a published map of the player’s can’t be played', () => {
    renderCard(communityMap({ isMine: true, online: false, locationCount: 4 }));

    expect(screen.getByText(/fewer than five working places/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Play/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy link/ })).not.toBeInTheDocument();
  });
});
