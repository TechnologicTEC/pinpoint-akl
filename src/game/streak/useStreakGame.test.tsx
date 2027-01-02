import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useLayoutEffect } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { OnlineApi, Profile, StreakResult } from '../../lib/onlineTypes';
import {
  GameError,
  PanoError,
  type GameApi,
  type GameHandle,
  type GameSummary,
  type PanoViewProps,
  type RoundInfo,
} from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { GameScreen } from '../GameScreen';

vi.mock('../../app/config', () => ({ config: { mapsProvider: 'mock', googleMapsApiKey: null } }));

// The sample panorama, with a way to report an error at a moment of the test's choosing.
const panorama = vi.hoisted(() => ({
  fail: (error: Error): void => {
    throw error; // replaced as the panorama mounts
  },
}));
vi.mock('../../pano', async (importOriginal) => {
  const { PanoView } = await importOriginal<typeof import('../../pano')>();
  return {
    PanoView: (props: PanoViewProps) => {
      useLayoutEffect(() => {
        panorama.fail = (error) => props.onError?.(error);
      });
      return <PanoView {...props} />;
    },
  };
});

const SERVER_DOWN =
  'The game server can’t be reached. Your game is saved: reload the page to carry on.';
const NO_STREET =
  'Street View has nothing to show here. Pin your best guess, or leave the game.';
const LOADING = 'Finding your street…';
const VIEWS = ['mock-pano', 'mock-map', 'mock-result-map'];

const square = [
  { lat: -36.9, lng: 174.7 },
  { lat: -36.8, lng: 174.7 },
  { lat: -36.8, lng: 174.8 },
  { lat: -36.9, lng: 174.8 },
];
const ACTUAL = { lat: -36.85, lng: 174.74 };

type Answer = Pick<StreakResult, 'correct'> & Partial<StreakResult>;

/** A server with streak games on it. Each game takes its answers from the list it is given. */
function createServer(...games: Answer[][]) {
  const played = games.map((answers, index) => ({
    handle: {
      gameId: `g-${index + 1}`,
      map: TEST_MAPS[0],
      settings: { movement: 'move', timeLimitS: null, rounds: 0 },
      mode: 'streak',
      challengeSlug: null,
    } satisfies GameHandle,
    answers,
    results: [] as StreakResult[],
  }));
  const find = (gameId: string) => {
    const game = played.find(({ handle }) => handle.gameId === gameId);
    if (!game) throw new GameError('unknown_game');
    return game;
  };
  const finished = (gameId: string) => find(gameId).results.at(-1)?.finished ?? false;
  let started = 1;

  const api = {
    getGame: vi.fn<GameApi['getGame']>(async (gameId) => ({
      ...find(gameId).handle,
      status: finished(gameId) ? 'finished' : 'active',
    })),
    getRound: vi.fn<GameApi['getRound']>(async (gameId) => {
      if (finished(gameId)) throw new GameError('game_finished');
      const roundNo = find(gameId).results.length + 1;
      return roundInfo(roundNo, `${gameId}-street-${roundNo}`);
    }),
    reportBadLocation: vi.fn<GameApi['reportBadLocation']>(async (_gameId, roundNo) =>
      roundInfo(roundNo, 'swapped'),
    ),
    getSummary: vi.fn<GameApi['getSummary']>(async (gameId): Promise<GameSummary> => {
      const { handle, results } = find(gameId);
      return {
        ...handle,
        totalScore: 0,
        rounds: results.map(({ roundNo, actual, guess }) => ({
          roundNo,
          actual,
          guess,
          distanceM: 900,
          score: 0,
          totalScore: 0,
          finished: false,
        })),
        finishedAt: '2027-01-01T00:05:00.000Z',
        xpGained: 25 * results.at(-1)!.streak,
        newBadges: [{ slug: 'first_game', name: 'First game', description: 'Finish a game.' }],
        streak: results.at(-1)!.streak,
      };
    }),
  };
  const online = {
    getProfile: vi.fn<OnlineApi['getProfile']>(
      async () => ({ nickname: 'Tūī', bestStreak: 5 }) as Profile,
    ),
    startStreak: vi.fn<OnlineApi['startStreak']>(async () => played[started++].handle),
    submitStreakGuess: vi.fn<OnlineApi['submitStreakGuess']>(async (gameId, _roundNo, guess) => {
      const { answers, results } = find(gameId);
      const answer = answers[results.length];
      const result: StreakResult = {
        roundNo: results.length + 1,
        actual: ACTUAL,
        guess,
        actualSuburb: { id: 'ponsonby', name: 'Ponsonby', paths: [square] },
        guessSuburb: answer.correct
          ? { id: 'ponsonby', name: 'Ponsonby' }
          : { id: 'otahuhu', name: 'Ōtāhuhu' },
        streak: results.length + Number(answer.correct),
        finished: !answer.correct,
        bestStreak: 5,
        ...answer,
      };
      results.push(result);
      return result;
    }),
  };
  return { api, online };
}

function roundInfo(roundNo: number, panoId: string): RoundInfo {
  return {
    roundNo,
    totalRounds: 0,
    target: { panoId },
    heading: 0,
    startedAt: '2027-01-01T00:00:00.000Z',
    deadline: null,
    totalScore: 0,
  };
}

const RIGHT = { correct: true };
const WRONG = { correct: false };

type Server = ReturnType<typeof createServer>;

function openGame({ api, online }: Server, { offline = false } = {}) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <h1>Home page</h1> },
      { path: '/streak', element: <h1>Streak page</h1> },
      { path: '/game/:gameId', element: <GameScreen /> },
    ],
    { initialEntries: ['/game/g-1'] },
  );
  const view = render(
    <StrictMode>
      <ApiProvider api={fakeApi(api)}>
        <OnlineProvider api={offline ? null : fakeOnline(online)}>
          <RouterProvider router={router} />
        </OnlineProvider>
      </ApiProvider>
    </StrictMode>,
  );
  return { router, ...view };
}

async function play(server: Server) {
  const view = openGame(server);
  await screen.findByTestId('hud-streak');
  return view;
}

const guessButton = () => screen.getByTestId('guess-button');
const placePin = () => fireEvent.click(screen.getByTestId('mock-map'));
const press = (key: string) => fireEvent.keyDown(document.body, { key });
const streetShown = () =>
  waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument());

async function guess() {
  placePin();
  fireEvent.click(guessButton());
  return screen.findByTestId('streak-result');
}

async function nextStreet(streak: number) {
  fireEvent.click(screen.getByRole('button', { name: 'Next street' }));
  await waitFor(() =>
    expect(screen.getByTestId('hud-streak')).toHaveTextContent(`Streak ${streak}`),
  );
}

describe('a streak game: guessing', () => {
  it('shows the streak in place of the round count, the score and the timer', async () => {
    await play(createServer([RIGHT]));

    expect(screen.getByTestId('hud-streak')).toHaveTextContent(/^Streak 0$/);
    for (const id of ['hud-round', 'hud-score', 'hud-timer']) {
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    }
    expect(
      screen.getByRole('heading', { level: 1, name: 'Suburb Streak, All Auckland' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('hud-streak')).toHaveFocus());
  });

  it('fetches the game and its round once', async () => {
    const server = createServer([RIGHT]);
    const { getGame, getRound } = server.api;
    await play(server);
    await streetShown();

    // StrictMode opens every game twice.
    expect(getGame).toHaveBeenCalledTimes(2);
    expect(getRound.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('allows no guess until a pin is placed', async () => {
    const server = createServer([RIGHT]);
    await play(server);
    expect(guessButton()).toBeDisabled();
    press('Enter');

    placePin();

    expect(guessButton()).toBeEnabled();
    expect(server.online.submitStreakGuess).not.toHaveBeenCalled();
  });

  it('submits the pin once however often the button is pressed', async () => {
    const server = createServer([RIGHT]);
    await play(server);
    placePin();
    fireEvent.click(guessButton());
    fireEvent.click(guessButton());
    await screen.findByTestId('streak-result');

    const { south, north, west, east } = TEST_MAPS[0].bounds;
    const [[gameId, roundNo, pin]] = server.online.submitStreakGuess.mock.calls;
    expect(server.online.submitStreakGuess).toHaveBeenCalledTimes(1);
    expect(gameId).toBe('g-1');
    expect(roundNo).toBe(1);
    expect(pin.lat).toBeCloseTo((south + north) / 2);
    expect(pin.lng).toBeCloseTo((west + east) / 2);
  });
});

describe('a streak game: a right answer', () => {
  it('says so, and shows the answer, the pin and the suburb on the map', async () => {
    await play(createServer([RIGHT]));

    expect(await guess()).toHaveTextContent('Yes, Ponsonby.');

    expect(screen.getByRole('status')).toHaveTextContent(/^Yes, Ponsonby\.$/);
    expect(screen.getByTestId('result-answer')).toBeInTheDocument();
    expect(screen.getByTestId('result-guess')).toBeInTheDocument();
    expect(screen.getAllByTestId('map-area')).toHaveLength(1);
    expect(screen.queryByTestId('streak-summary')).not.toBeInTheDocument();
  });

  it('goes on to the next street with a longer streak and no pin', async () => {
    await play(createServer([RIGHT, RIGHT]));
    await guess();
    await nextStreet(1);

    expect(screen.queryByTestId('guess-pin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('map-area')).not.toBeInTheDocument();
    expect(guessButton()).toBeDisabled();
    await guess();
    expect(screen.getByRole('heading', { level: 2, name: 'Streak 2' })).toBeInTheDocument();
  });

  it('can be the last one, and then shows the ending', async () => {
    await play(createServer([{ correct: true, finished: true }]));

    expect(await guess()).toHaveTextContent('Yes, Ponsonby.');

    expect(screen.getByTestId('streak-final')).toHaveTextContent('Final streak: 1');
    expect(screen.getByTestId('streak-again')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next street' })).not.toBeInTheDocument();
  });
});

describe('a streak game: the ending', () => {
  it('follows a wrong answer, with the XP and badges from the summary', async () => {
    const server = createServer([RIGHT, WRONG]);
    await play(server);
    await guess();
    await nextStreet(1);

    expect(await guess()).toHaveTextContent('No. That was Ponsonby. Your pin is in Ōtāhuhu.');

    expect(screen.getByRole('status')).toHaveTextContent(
      'No. That was Ponsonby. Your pin is in Ōtāhuhu. Final streak: 1.',
    );
    expect(screen.getByTestId('streak-final')).toHaveTextContent('Final streak: 1');
    expect(screen.getByTestId('streak-best')).toHaveTextContent('Your best streak is 5.');
    expect(await screen.findByText('+25 XP')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'New badges' })).toHaveTextContent('First game');
    expect(screen.getAllByTestId('map-area')).toHaveLength(1);
    expect(screen.getByTestId('streak-again')).toHaveFocus();
  });

  it.each([
    ['beats', 0, 'That’s a new best streak.'],
    ['ties with', 1, 'Your best streak is 1.'],
  ])('says whether its only answer %s the best in the profile', async (_case, best, text) => {
    const server = createServer([{ correct: true, finished: true, bestStreak: 1 }]);
    server.online.getProfile.mockResolvedValueOnce({ bestStreak: best } as Profile);
    server.online.getProfile.mockResolvedValueOnce({ bestStreak: best } as Profile); // StrictMode
    server.online.getProfile.mockResolvedValue({ bestStreak: 1 } as Profile);
    await play(server);
    await guess();
    await screen.findByText('+25 XP');

    expect(screen.getByTestId('streak-best')).toHaveTextContent(text);
  });

  it.each([
    ['beats', 0, 'That’s a new best streak.'],
    ['ties with', 1, 'Your best streak is 1.'],
  ])('says whether it %s the best an earlier answer gave', async (_case, best, text) => {
    const server = createServer([
      { correct: true, bestStreak: best },
      { correct: false, bestStreak: 1 },
    ]);
    // Out of date: the answer knows better.
    server.online.getProfile.mockResolvedValue({ bestStreak: 1 - best } as Profile);
    await play(server);
    await guess();
    await nextStreet(1);
    await guess();

    expect(screen.getByTestId('streak-best')).toHaveTextContent(text);
  });

  it('brings the profile up to date', async () => {
    const server = createServer([WRONG]);
    await play(server);
    const before = server.online.getProfile.mock.calls.length;
    await guess();

    await waitFor(() => expect(server.online.getProfile).toHaveBeenCalledTimes(before + 1));
  });

  it('stays when the summary does not load', async () => {
    const server = createServer([WRONG]);
    server.api.getSummary.mockRejectedValue(new GameError('server_unavailable'));
    await play(server);
    await guess();

    expect(await screen.findByRole('alert')).toHaveTextContent('didn’t load');
    expect(screen.getByTestId('streak-final')).toBeInTheDocument();
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
  });

  it('is the same after a reload', async () => {
    const server = createServer([RIGHT, WRONG]);
    const first = await play(server);
    await guess();
    await nextStreet(1);
    await guess();
    await screen.findByText('+25 XP');
    const ending = screen.getByTestId('streak-summary').textContent;
    first.unmount();

    openGame(server);

    expect(await screen.findByTestId('streak-summary')).toHaveTextContent('Final streak: 1');
    await waitFor(() =>
      expect(screen.getByTestId('streak-summary').textContent).toBe(ending),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Final streak: 1\. New badge: First game\.$/,
    );
    expect(screen.getAllByTestId('result-round')).toHaveLength(1); // the last answer
    expect(screen.queryByTestId('summary')).not.toBeInTheDocument();
  });

  it('plays again on the same three views', async () => {
    const server = createServer([RIGHT, WRONG], [WRONG]);
    const { router } = await play(server);
    const mounted = VIEWS.map((id) => screen.getByTestId(id));
    const expectSameViews = () =>
      VIEWS.forEach((id, index) => expect(screen.getByTestId(id)).toBe(mounted[index]));
    await guess();
    expectSameViews();
    await nextStreet(1);
    await guess();
    expectSameViews();

    fireEvent.click(screen.getByTestId('streak-again'));

    await waitFor(() => expect(screen.getByTestId('hud-streak')).toHaveTextContent('Streak 0'));
    expect(router.state.location.pathname).toBe('/game/g-2');
    expect(server.online.startStreak).toHaveBeenCalledExactlyOnceWith('auckland');
    expectSameViews();
    await guess();
    expect(server.online.submitStreakGuess).toHaveBeenLastCalledWith('g-2', 1, expect.anything());
  });
});

describe('a streak game: keys', () => {
  it.each(['Enter', ' '])('presses the main button with %j in every phase', async (key) => {
    const { router } = await play(createServer([RIGHT, WRONG], [RIGHT]));
    placePin();
    press(key);
    expect(await screen.findByTestId('streak-result')).toHaveTextContent('Yes');
    press(key);
    await waitFor(() => expect(screen.getByTestId('hud-streak')).toHaveTextContent('Streak 1'));
    placePin();
    press(key);
    await screen.findByTestId('streak-summary');
    press(key);

    await waitFor(() => expect(router.state.location.pathname).toBe('/game/g-2'));
    await screen.findByTestId('hud-streak');
  });
});

describe('a streak game: played somewhere else as well', () => {
  it('catches up when the round was answered there', async () => {
    const server = createServer([RIGHT, RIGHT]);
    await play(server);
    placePin();
    await server.online.submitStreakGuess('g-1', 1, ACTUAL);
    server.online.submitStreakGuess.mockRejectedValueOnce(new GameError('wrong_round'));
    fireEvent.click(guessButton());

    await waitFor(() => expect(screen.getByTestId('hud-streak')).toHaveTextContent('Streak 1'));
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
  });

  it.each(['wrong_round', 'game_finished'] as const)(
    'shows the ending when the game was finished there: %s',
    async (code) => {
      const server = createServer([WRONG]);
      await play(server);
      placePin();
      await server.online.submitStreakGuess('g-1', 1, ACTUAL);
      server.online.submitStreakGuess.mockRejectedValueOnce(new GameError(code));
      fireEvent.click(guessButton());

      expect(await screen.findByTestId('streak-final')).toHaveTextContent('Final streak: 0');
      expect(screen.queryByTestId('streak-result')).not.toBeInTheDocument();
    },
  );
});

describe('a streak game: panorama failures', () => {
  const noPanorama = () => act(async () => panorama.fail(new PanoError('not_found')));
  const providerDown = () => act(async () => panorama.fail(new PanoError('provider_down')));

  it('swaps a street with no panorama', async () => {
    const server = createServer([RIGHT]);
    server.api.getRound.mockResolvedValue(roundInfo(1, 'bad-1'));
    await play(server);

    await waitFor(() => expect(server.api.reportBadLocation).toHaveBeenCalledTimes(1));
    expect(server.api.reportBadLocation).toHaveBeenCalledWith('g-1', 1);
    await streetShown();
    expect(screen.getByTestId('mock-pano').dataset.target).toContain('swapped');
  });

  it.each(['rate_limited', 'no_locations'] as const)(
    'still takes a guess when there is no swap left: %s',
    async (code) => {
      const server = createServer([RIGHT]);
      server.api.getRound.mockResolvedValue(roundInfo(1, 'bad-1'));
      server.api.reportBadLocation.mockRejectedValue(new GameError(code));
      await play(server);

      expect(await screen.findAllByText(NO_STREET)).toHaveLength(2); // to see and to hear
      expect(screen.getByRole('status')).toHaveTextContent(NO_STREET);
      expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
      expect(screen.getByTestId('leave-game')).toBeInTheDocument();
      expect(screen.getByTestId('mock-pano').closest('[inert]')).not.toBeNull();
      expect(screen.queryByTestId('return-to-start')).not.toBeInTheDocument();
      expect(await guess()).toHaveTextContent('Yes, Ponsonby.');
      expect(screen.queryByText(NO_STREET)).not.toBeInTheDocument();
    },
  );

  it('catches up when the street to swap was answered somewhere else', async () => {
    const server = createServer([RIGHT, RIGHT]);
    await play(server);
    await streetShown();
    await server.online.submitStreakGuess('g-1', 1, ACTUAL);
    server.api.reportBadLocation.mockRejectedValue(new GameError('wrong_round'));
    await noPanorama();

    await waitFor(() => expect(screen.getByTestId('hud-streak')).toHaveTextContent('Streak 1'));
  });

  it('says so when Street View is down, and reports no location', async () => {
    const server = createServer([RIGHT]);
    await play(server);
    await providerDown();

    expect(screen.getByTestId('game-error')).toHaveTextContent('Street View isn’t available');
    expect(server.api.reportBadLocation).not.toHaveBeenCalled();
  });

  it('remembers a failure until the next street needs the panorama', async () => {
    await play(createServer([RIGHT, RIGHT]));
    await guess();
    await providerDown();
    expect(screen.getByTestId('streak-result')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next street' }));

    expect(await screen.findByTestId('game-error')).toHaveTextContent('Street View');
  });

  it('remembers a failure into the next game', async () => {
    await play(createServer([WRONG], [RIGHT]));
    await guess();
    await providerDown();

    fireEvent.click(screen.getByTestId('streak-again'));

    expect(await screen.findByTestId('game-error')).toHaveTextContent('Street View');
  });
});

describe('a streak game: server failures', () => {
  it('needs the server to take the guesses', async () => {
    openGame(createServer([RIGHT]), { offline: true });

    expect(await screen.findByTestId('game-error')).toHaveTextContent(SERVER_DOWN);
    expect(screen.queryByTestId('hud-streak')).not.toBeInTheDocument();
  });

  it('waits for the connection before it shows a street', async () => {
    const server = createServer([RIGHT]);
    const profile = deferred<Profile>();
    server.online.getProfile.mockReturnValue(profile.promise);
    openGame(server);
    await act(async () => {});
    expect(screen.queryByTestId('hud-streak')).not.toBeInTheDocument();
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();

    await act(async () => profile.resolve({ nickname: 'Tūī', bestStreak: 5 } as Profile));

    expect(screen.getByTestId('hud-streak')).toBeInTheDocument();
    await streetShown();
  });

  it('says so when a guess cannot be sent', async () => {
    const server = createServer([RIGHT]);
    server.online.submitStreakGuess.mockRejectedValue(new GameError('server_unavailable'));
    await play(server);
    placePin();
    fireEvent.click(guessButton());

    expect(await screen.findByTestId('game-error')).toHaveTextContent(SERVER_DOWN);
  });

  it('ignores a late answer for a game the player has moved on from', async () => {
    const server = createServer([RIGHT], [RIGHT]);
    const answer = deferred<StreakResult>();
    server.online.submitStreakGuess.mockReturnValueOnce(answer.promise);
    const { router } = await play(server);
    placePin();
    fireEvent.click(guessButton());

    await act(() => router.navigate('/game/g-2'));
    await screen.findByTestId('hud-streak');
    await act(async () => answer.reject(new GameError('server_unavailable')));

    expect(screen.getByTestId('hud-streak')).toHaveTextContent('Streak 0');
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
  });
});
