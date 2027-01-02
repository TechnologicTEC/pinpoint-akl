import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { ChallengeInfo, OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameApi } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { ChallengePage } from './ChallengePage';
import { shareLink } from './shareLink';

const challenge: ChallengeInfo = {
  slug: 'abcd2345',
  map: TEST_MAPS[2],
  settings: { movement: 'nomove', timeLimitS: 120, rounds: 5 },
  dailyDate: null,
  creatorNickname: 'Kererū',
  isCreator: false,
  players: 3,
  myGame: null,
};
const own: ChallengeInfo = { ...challenge, isCreator: true };
const finished: ChallengeInfo = {
  ...challenge,
  myGame: { gameId: 'g-1', status: 'finished', totalScore: 12_345 },
};

const results = (info: ChallengeInfo) => ({
  challenge: info,
  entries: [
    {
      rank: 1,
      playerId: 'me',
      nickname: 'Tūī',
      totalScore: 12_345,
      roundScores: [5000, 4000, 3000, 345, 0],
      finishedAt: '2027-01-01T20:00:00Z',
      isMe: true,
    },
  ],
});

function renderChallenge(overrides: Partial<OnlineApi> = {}, games: Partial<GameApi> = {}) {
  const online = fakeOnline({
    getProfile: () => Promise.resolve({ nickname: 'Tūī' } as Profile),
    getChallenge: vi.fn<OnlineApi['getChallenge']>().mockResolvedValue(challenge),
    ...overrides,
  });
  const api = fakeApi({
    startGame: vi.fn<GameApi['startGame']>().mockResolvedValue({
      gameId: 'g-1',
      map: challenge.map,
      settings: challenge.settings,
    }),
    ...games,
  });
  const router = createMemoryRouter(
    [
      { path: '/c/:slug', element: <ChallengePage /> },
      { path: '/game/:gameId', element: <h1>Game screen</h1> },
    ],
    { initialEntries: ['/c/abcd2345'] },
  );
  render(
    <ApiProvider api={api}>
      <OnlineProvider api={online}>
        <RouterProvider router={router} />
      </OnlineProvider>
    </ApiProvider>,
  );
  return { api, online, router, user: userEvent.setup() };
}

const answers = (info: ChallengeInfo): Partial<OnlineApi> => ({
  getChallenge: async () => info,
  challengeResults: async () => results(info),
});

describe('ChallengePage', () => {
  it('shows who set the challenge, its map and settings, and how many have played', async () => {
    const { online } = renderChallenge();

    expect(await screen.findByText('Set by Kererū')).toBeInTheDocument();
    expect(online.getChallenge).toHaveBeenCalledWith('abcd2345');
    expect(screen.getByRole('heading', { level: 1, name: 'Challenge' })).toBeInTheDocument();
    expect(screen.getByText('3 players so far')).toBeInTheDocument();
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    const values = screen.getAllByRole('definition').map((value) => value.textContent);
    expect(terms).toEqual(['Map', 'Movement', 'Round timer', 'Rounds']);
    expect(values).toEqual(['Central Isthmus', 'No moving', '2 min', '5']);
  });

  it('60 s reads 1 min', async () => {
    const settings = { ...challenge.settings, timeLimitS: 60 };
    renderChallenge({ getChallenge: async () => ({ ...challenge, settings }) });

    expect(await screen.findByText('1 min')).toBeInTheDocument();
  });

  it.each([
    ['rate_limited', 'That’s a lot of games for one day. Try again tomorrow.'],
    [
      'server_full',
      'The game server is full right now. You can still play a solo game on an official map.',
    ],
  ] as const)('says why the game did not start: %s', async (code, message) => {
    const { user } = renderChallenge(
      {},
      { startGame: () => Promise.reject(new GameError(code)) },
    );

    await user.click(await screen.findByTestId('challenge-play'));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it.each([
    [0, 'No one has played it yet'],
    [1, '1 player so far'],
  ])('counts %i players as "%s"', async (players, text) => {
    renderChallenge({ getChallenge: async () => ({ ...challenge, players }) });

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('starts the challenge from its button, and fetches no results before then', async () => {
    const challengeResults = vi.fn<OnlineApi['challengeResults']>();
    const { api, router, user } = renderChallenge({ challengeResults });

    const play = await screen.findByTestId('challenge-play');
    expect(play).toHaveAccessibleName('Play this challenge');
    expect(screen.queryByTestId('challenge-copy')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Challenge link')).not.toBeInTheDocument();
    expect(challengeResults).not.toHaveBeenCalled();

    await user.click(play);

    expect(api.startGame).toHaveBeenCalledWith('central', challenge.settings, 'abcd2345');
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-1'));
  });

  it('offers to carry on with a game that is under way', async () => {
    const active: ChallengeInfo = {
      ...challenge,
      myGame: { gameId: 'g-1', status: 'active', totalScore: 4000 },
    };
    const { router, user } = renderChallenge({ getChallenge: async () => active });

    const play = await screen.findByTestId('challenge-play');
    expect(play).toHaveAccessibleName('Carry on');
    expect(screen.queryByTestId('results-board')).not.toBeInTheDocument();

    await user.click(play);
    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-1'));
  });

  it('shows the score and the results board to a player who has finished', async () => {
    renderChallenge(answers(finished));

    expect(await screen.findByText('You scored 12,345 out of 25,000.')).toBeInTheDocument();
    expect(await screen.findByTestId('results-board')).toBeInTheDocument();
    expect(screen.queryByTestId('challenge-play')).not.toBeInTheDocument();
  });

  it('shows the results board to the creator before they have played', async () => {
    renderChallenge(answers(own));

    expect(await screen.findByTestId('results-board')).toBeInTheDocument();
    expect(screen.getByTestId('challenge-play')).toBeInTheDocument();
  });

  it('shows no results, and no error, when the server does not allow them', async () => {
    const challengeResults = vi
      .fn<OnlineApi['challengeResults']>()
      .mockRejectedValue(new GameError('not_allowed'));
    renderChallenge({ getChallenge: async () => own, challengeResults });
    await screen.findByTestId('challenge-play');
    await act(async () => {});

    expect(challengeResults).toHaveBeenCalled();
    expect(screen.queryByTestId('results-board')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('gives the creator the link in a read-only field, and copies it', async () => {
    const { user } = renderChallenge(answers(own));

    await screen.findByTestId('results-board');
    const field = screen.getByLabelText('Challenge link');
    expect(field).toHaveValue(shareLink('abcd2345'));
    expect(field).toHaveAttribute('readonly');
    const copy = screen.getByTestId('challenge-copy');
    expect(copy).toHaveAccessibleName('Copy link');

    await user.click(copy);

    expect(await navigator.clipboard.readText()).toBe(shareLink('abcd2345'));
    expect(screen.getByRole('status')).toHaveTextContent('Link copied.');
  });

  it.each([
    [
      'refuses',
      () => {
        vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
      },
    ],
    [
      'is missing',
      () => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      },
    ],
  ])('selects the link instead when the clipboard %s', async (_how, breakClipboard) => {
    const { user } = renderChallenge(answers(own));
    await screen.findByTestId('results-board');
    const field = screen.getByLabelText<HTMLInputElement>('Challenge link');
    breakClipboard();

    await user.click(screen.getByTestId('challenge-copy'));

    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    expect(screen.getByRole('status')).toHaveTextContent(
      'The link is selected. Copy it from the box.',
    );
  });

  it('says so for a link that leads to no challenge', async () => {
    renderChallenge({
      getChallenge: () => Promise.reject(new GameError('unknown_challenge')),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That challenge link doesn’t lead anywhere.',
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Play a solo game' })).toHaveAttribute('href', '/play');
  });

  it('says when the challenge doesn’t load, and loads it on a retry', async () => {
    const getChallenge = vi
      .fn<OnlineApi['getChallenge']>()
      .mockRejectedValueOnce(new GameError('server_unavailable'))
      .mockResolvedValue(challenge);
    const { user } = renderChallenge({ getChallenge });

    expect(await screen.findByRole('alert')).toHaveTextContent('The challenge didn’t load.');

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('challenge-play')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('shows the score when the game was finished in another tab', async () => {
    const getChallenge = vi
      .fn<OnlineApi['getChallenge']>()
      .mockResolvedValueOnce(challenge)
      .mockResolvedValue(finished);
    const { user } = renderChallenge(
      { getChallenge, challengeResults: async () => results(finished) },
      { startGame: () => Promise.reject(new GameError('already_played')) },
    );

    await user.click(await screen.findByTestId('challenge-play'));

    expect(await screen.findByText('You scored 12,345 out of 25,000.')).toBeInTheDocument();
    expect(screen.queryByTestId('challenge-play')).not.toBeInTheDocument();
  });

  it('keeps the page and says so when the game does not start', async () => {
    const getChallenge = vi
      .fn<OnlineApi['getChallenge']>()
      .mockResolvedValueOnce(challenge)
      .mockRejectedValue(new GameError('server_unavailable'));
    const { user } = renderChallenge(
      { getChallenge },
      { startGame: () => Promise.reject(new GameError('server_unavailable')) },
    );

    await user.click(await screen.findByTestId('challenge-play'));

    expect(await screen.findByRole('alert')).toHaveTextContent('The game didn’t start.');
    expect(within(screen.getByRole('alert')).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('challenge-play')).toBeEnabled();
  });

  it('says a daily’s link is the daily of its date, set by no one', async () => {
    renderChallenge({
      getChallenge: async () => ({ ...challenge, dailyDate: '2027-01-02', creatorNickname: null }),
    });

    expect(
      await screen.findByText('The daily challenge for Saturday 2 January'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Set by/)).not.toBeInTheDocument();
  });

  it('needs the server', () => {
    render(
      <OnlineProvider api={null}>
        <RouterProvider
          router={createMemoryRouter([{ path: '/c/:slug', element: <ChallengePage /> }], {
            initialEntries: ['/c/abcd2345'],
          })}
        />
      </OnlineProvider>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Challenge' })).toBeInTheDocument();
    expect(screen.getByTestId('online-required')).toBeInTheDocument();
  });
});
