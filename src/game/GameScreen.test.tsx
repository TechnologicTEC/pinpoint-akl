import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useLayoutEffect } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/context';
import { createLocalApi } from '../api/localApi';
import { PlayPage } from '../features/play/PlayPage';
import { boundsCenter } from '../lib/geo';
import { createRng } from '../lib/rng';
import { formatScore } from '../lib/format';
import type { OnlineApi } from '../lib/onlineTypes';
import {
  DEFAULT_SETTINGS,
  GameError,
  PanoError,
  type GameApi,
  type GameSettings,
  type GameSummary,
  type GuessResult,
  type PanoTarget,
  type PanoViewProps,
  type RoundInfo,
} from '../lib/types';
import { OnlineProvider } from '../online/OnlineProvider';
import { deferred, fakeOnline } from '../test/helpers';
import { compassPoint } from './bearing';
import { GameScreen } from './GameScreen';

vi.mock('../app/config', () => ({ config: { mapsProvider: 'mock', googleMapsApiKey: null } }));

// The sample panorama, with a way to report an error at a moment of the test's choosing: Google's
// script can fail to load long after the round that asked for it.
const panorama = vi.hoisted(() => ({
  fail: (error: Error): void => {
    throw error; // replaced as the panorama mounts
  },
}));
vi.mock('../pano', async (importOriginal) => {
  const { PanoView } = await importOriginal<typeof import('../pano')>();
  return {
    PanoView: (props: PanoViewProps) => {
      // In the layout phase, so that it is never a render behind what the test can see.
      useLayoutEffect(() => {
        panorama.fail = (error) => props.onError?.(error);
      });
      return <PanoView {...props} />;
    },
  };
});

const DOWN_MESSAGE =
  'Street View isn’t available right now. Your game is saved: check your connection and reload ' +
  'the page to carry on. If that doesn’t help, try again tomorrow.';
const LOADING = 'Finding your street…';
const ELSEWHERE = 'This round was answered in another tab';
const SERVER_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const NO_GUESS = null;

function createApi(): GameApi {
  const items = new Map<string, string>();
  const api = createLocalApi({
    storage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
    },
    now: () => Date.now(),
    random: createRng('game screen'),
  });
  return {
    ...api,
    startGame: vi.fn(api.startGame),
    submitGuess: vi.fn(api.submitGuess),
    reportBadLocation: vi.fn(api.reportBadLocation),
  };
}

/**
 * The api with targets of the test's choosing, or the real one where `targetFor` gives null. It is
 * asked with the round and how many locations have been reported so far.
 */
function withTargets(
  api: GameApi,
  targetFor: (roundNo: number, reported: number) => PanoTarget | null,
): GameApi {
  let reported = 0;
  const swap = (round: RoundInfo) => ({
    ...round,
    target: targetFor(round.roundNo, reported) ?? round.target,
  });
  return {
    ...api,
    getRound: async (gameId) => swap(await api.getRound(gameId)),
    reportBadLocation: vi.fn(async (gameId: string, roundNo: number) => {
      const round = await api.reportBadLocation(gameId, roundNo);
      reported += 1;
      return swap(round);
    }),
  };
}

function renderAt(
  api: GameApi,
  path: string,
  playPage = <h1>Play page</h1>,
  online: OnlineApi | null = null,
) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <h1>Home page</h1> },
      { path: '/play', element: playPage },
      { path: '/c/:slug', element: <h1>Challenge page</h1> },
      { path: '/game/:gameId', element: <GameScreen /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <StrictMode>
      <ApiProvider api={api}>
        <OnlineProvider api={online}>
          <RouterProvider router={router} />
        </OnlineProvider>
      </ApiProvider>
    </StrictMode>,
  );
  return router;
}

async function startGame(api: GameApi, settings: Partial<GameSettings> = {}) {
  return api.startGame('central', { ...DEFAULT_SETTINGS, ...settings });
}

/** Starts a game and opens its screen. */
async function play(settings: Partial<GameSettings> = {}, api = createApi()) {
  const { gameId, map } = await startGame(api, settings);
  const router = renderAt(api, `/game/${gameId}`);
  // The round can be on screen a moment before its effects have run. The last of them gives its
  // number the focus, which would otherwise come in the middle of the test.
  await waitFor(() => expect(screen.getByTestId('hud-round')).toHaveFocus());
  return { api, gameId, map, router, user: userEvent.setup() };
}

/** Answers the rounds from `from` on without the screen, as another tab would. */
async function answerRounds(api: GameApi, gameId: string, from = 1) {
  for (let roundNo = from; roundNo <= 5; roundNo += 1) {
    await api.submitGuess(gameId, roundNo, { lat: -36.9, lng: 174.75 });
  }
}

const guessButton = () => screen.getByTestId('guess-button');
const placePin = () => fireEvent.click(screen.getByTestId('mock-map'));
const signal = (name: 'reset' | 'north') =>
  Number(screen.getByTestId('mock-pano').getAttribute(`data-${name}-signal`));
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key, ...init });

async function answerRound() {
  placePin();
  fireEvent.click(guessButton());
  return screen.findByTestId('round-result');
}

async function nextRound(roundNo: number) {
  fireEvent.click(screen.getByTestId('next-button'));
  await waitFor(() => expect(screen.getByTestId('hud-round')).toHaveTextContent(`${roundNo} of 5`));
}

async function playToSummary() {
  for (let roundNo = 1; roundNo <= 5; roundNo += 1) {
    if (roundNo > 1) await nextRound(roundNo);
    await answerRound();
  }
  fireEvent.click(screen.getByTestId('next-button'));
  return screen.findByTestId('summary');
}

describe('GameScreen: playing', () => {
  it('opens on the first round with nothing guessed', async () => {
    await play();

    expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 1 of 5');
    expect(screen.getByTestId('hud-score')).toHaveTextContent('0 points');
    expect(screen.queryByTestId('hud-timer')).not.toBeInTheDocument();
    expect(guessButton()).toBeDisabled();
    expect(screen.queryByTestId('guess-pin')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument());
  });

  it('plays a round: pin, guess, result', async () => {
    const { api, gameId, map } = await play();

    placePin();
    expect(screen.getByTestId('guess-pin')).toBeInTheDocument();
    expect(guessButton()).toBeEnabled();
    fireEvent.click(guessButton());

    const panel = within(await screen.findByTestId('round-result'));
    expect(api.submitGuess).toHaveBeenCalledExactlyOnceWith(gameId, 1, boundsCenter(map.bounds));
    const result = await vi.mocked(api.submitGuess).mock.results[0].value;
    expect(panel.getByTestId('result-score')).toHaveTextContent(formatScore(result.score));
    expect(panel.getByTestId('result-distance')).toHaveTextContent(/^\d+(\.\d)? k?m$/);
    expect(panel.queryByText('Time’s up')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('result-round')).toHaveLength(1);
  });

  it('carries the score into the next round and clears the pin', async () => {
    const { api } = await play();
    await answerRound();
    const { totalScore } = await vi.mocked(api.submitGuess).mock.results[0].value;

    await nextRound(2);

    expect(screen.getByTestId('hud-score')).toHaveTextContent(`${formatScore(totalScore)} points`);
    expect(screen.queryByTestId('round-result')).not.toBeInTheDocument();
    expect(screen.queryByTestId('guess-pin')).not.toBeInTheDocument();
    expect(guessButton()).toBeDisabled();
  });

  it('plays five rounds to a total out of 25,000', async () => {
    const { api } = await play();
    await playToSummary();

    const results = await Promise.all(
      vi.mocked(api.submitGuess).mock.results.map(({ value }) => value),
    );
    const sum = results.reduce((total, { score }) => total + score, 0);
    expect(results).toHaveLength(5);
    expect(screen.getByTestId('summary-total')).toHaveTextContent(formatScore(sum));
    expect(screen.getByTestId('summary-total')).toHaveTextContent('25,000');
    expect(screen.getAllByTestId('result-round')).toHaveLength(5);
  });

  it('submits once however fast the guess button is pressed', async () => {
    const { api, user } = await play();
    placePin();

    await user.dblClick(guessButton());

    await screen.findByTestId('round-result');
    expect(api.submitGuess).toHaveBeenCalledTimes(1);
  });

  it('ignores the second click of a double click that lands on the next button', async () => {
    await play();
    await answerRound();

    fireEvent.click(screen.getByTestId('next-button'), { detail: 2 });
    await act(async () => {});

    expect(screen.getByTestId('round-result')).toBeInTheDocument();
  });

  it('keeps one panorama, one guess map and one result map from the first round to the next game', async () => {
    const { router, gameId } = await play();
    const views = ['mock-pano', 'mock-map', 'mock-result-map'];
    const mounted = views.map((id) => screen.getByTestId(id));
    const expectSameViews = () => {
      views.forEach((id, index) => expect(screen.getByTestId(id)).toBe(mounted[index]));
    };

    for (let roundNo = 1; roundNo <= 5; roundNo += 1) {
      if (roundNo > 1) await nextRound(roundNo);
      expectSameViews();
      await answerRound();
      expectSameViews();
    }
    fireEvent.click(screen.getByTestId('next-button'));
    await screen.findByTestId('summary');
    expectSameViews();

    fireEvent.click(screen.getByTestId('play-again'));
    await screen.findByTestId('hud-round');
    expect(router.state.location.pathname).not.toBe(`/game/${gameId}`);
    expectSameViews();
  });

  it('hides the views that are not in use from everyone', async () => {
    await play();
    const hidden = (id: string) => screen.getByTestId(id).closest('[inert]');

    expect(hidden('mock-pano')).toBeNull();
    expect(hidden('mock-map')).toBeNull();
    expect(hidden('mock-result-map')).toHaveAttribute('aria-hidden', 'true');

    await answerRound();
    expect(hidden('mock-pano')).toHaveAttribute('aria-hidden', 'true');
    expect(hidden('mock-map')).toHaveAttribute('aria-hidden', 'true');
    expect(hidden('mock-result-map')).toBeNull();
  });

  it('opens and closes the map sheet', async () => {
    const { user } = await play();
    const toggle = screen.getByRole('button', { name: 'Open map' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Close map' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Open map' })).toBeInTheDocument();
  });

  it('closes the map sheet for the next round', async () => {
    const { user } = await play();
    await user.click(screen.getByRole('button', { name: 'Open map' }));
    await answerRound();
    await nextRound(2);

    expect(screen.getByRole('button', { name: 'Open map' })).toBeInTheDocument();
  });
});

describe('GameScreen: clock', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2027-01-01T08:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function playTimed(timeLimitS: number, api = createApi(), waitedMs = 0) {
    const { gameId } = await startGame(api, { timeLimitS });
    if (waitedMs > 0) {
      await api.getRound(gameId); // starts the clock
      vi.advanceTimersByTime(waitedMs);
    }
    renderAt(api, `/game/${gameId}`);
    await advance(0);
    return { api, gameId };
  }

  it('counts down, and marks the last ten seconds as urgent', async () => {
    await playTimed(75);
    const timer = () => screen.getByTestId('hud-timer');
    expect(timer()).toHaveTextContent('1:15');
    expect(timer()).not.toHaveAttribute('data-urgent');

    await advance(64_000);
    expect(timer()).toHaveTextContent('0:11');
    expect(timer()).not.toHaveAttribute('data-urgent');

    await advance(1_000);
    expect(timer()).toHaveTextContent('10');
    expect(timer()).toHaveAttribute('data-urgent');
  });

  it('submits no guess when the time runs out with no pin placed', async () => {
    const { api, gameId } = await playTimed(10);

    await advance(9_900);
    expect(screen.queryByTestId('round-result')).not.toBeInTheDocument();
    await advance(100);

    const panel = within(screen.getByTestId('round-result'));
    expect(panel.getByText('Time’s up')).toBeInTheDocument();
    expect(panel.getByTestId('result-score')).toHaveTextContent(/^0 points$/);
    expect(api.submitGuess).toHaveBeenCalledExactlyOnceWith(gameId, 1, NO_GUESS);
  });

  it('submits the placed pin when the time runs out', async () => {
    const { api, gameId } = await playTimed(10);
    placePin();
    await advance(10_000);

    const panel = within(screen.getByTestId('round-result'));
    expect(panel.getByText('Time’s up')).toBeInTheDocument();
    expect(panel.getByTestId('result-distance')).toHaveTextContent(/km?$/);
    expect(api.submitGuess).toHaveBeenCalledExactlyOnceWith(gameId, 1, expect.any(Object));
  });

  it('does not say the time is up for a guess made in time', async () => {
    const { api } = await playTimed(10);
    placePin();
    fireEvent.click(guessButton());
    await advance(20_000);

    expect(screen.getByTestId('round-result')).toBeInTheDocument();
    expect(screen.queryByText('Time’s up')).not.toBeInTheDocument();
    expect(api.submitGuess).toHaveBeenCalledTimes(1);
  });

  it('gives the next round its own clock', async () => {
    const { api } = await playTimed(10);
    await advance(10_000);
    await advance(30_000); // reading the result does not use up the next round
    fireEvent.click(screen.getByTestId('next-button'));
    await advance(0);

    expect(screen.getByTestId('hud-timer')).toHaveTextContent('10');
    placePin();
    fireEvent.click(guessButton());
    await advance(0);
    expect(screen.queryByText('Time’s up')).not.toBeInTheDocument();
    expect(api.submitGuess).toHaveBeenCalledTimes(2);
  });

  it('shows the result at once for a round whose time ran out before the screen opened', async () => {
    const { api, gameId } = await playTimed(10, createApi(), 70_000);
    await advance(0);

    const panel = within(screen.getByTestId('round-result'));
    expect(panel.getByText('Time’s up')).toBeInTheDocument();
    expect(api.submitGuess).toHaveBeenCalledExactlyOnceWith(gameId, 1, NO_GUESS);
  });

  /** A timed game on two tabs: the other one answers round 1, then this one's clock runs out. */
  async function timeOutAfterTheOtherTab() {
    const local = createApi();
    const api = { ...local, getRound: vi.fn(local.getRound) };
    const { gameId } = await playTimed(10, api);
    await local.submitGuess(gameId, 1, { lat: -36.9, lng: 174.75 });
    const fetched = api.getRound.mock.calls.length;
    await advance(10_000);
    return { api, gameId, fetched };
  }

  it('a timed-out submit in a second tab shows "This round was answered in another tab" with a Continue button and fetches no round until it is pressed', async () => {
    const { api, fetched } = await timeOutAfterTheOtherTab();

    expect(screen.getByRole('heading', { name: ELSEWHERE })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(ELSEWHERE);
    expect(screen.queryByTestId('hud-round')).not.toBeInTheDocument();
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
    const onwards = screen.getByRole('button', { name: 'Continue' });
    expect(onwards).toHaveFocus();
    await advance(60_000);
    expect(api.getRound).toHaveBeenCalledTimes(fetched);

    fireEvent.click(onwards);
    await advance(0);

    expect(api.getRound).toHaveBeenCalledTimes(fetched + 1);
    expect(screen.queryByRole('heading', { name: ELSEWHERE })).not.toBeInTheDocument();
    expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 2 of 5');
    expect(screen.getByTestId('hud-timer')).toHaveTextContent('10'); // its clock starts only now
  });

  it('continues from another tab with the main button keys, keeping the same views', async () => {
    await timeOutAfterTheOtherTab();
    const views = ['mock-pano', 'mock-map', 'mock-result-map'];
    const mounted = views.map((id) => screen.getByTestId(id));
    for (const id of views) expect(screen.getByTestId(id).closest('[inert]')).not.toBeNull();

    press('Enter');
    await advance(0);

    expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 2 of 5');
    views.forEach((id, index) => expect(screen.getByTestId(id)).toBe(mounted[index]));
  });

  it('can be left for the map picker instead of continuing', async () => {
    await timeOutAfterTheOtherTab();

    expect(screen.getByRole('link', { name: 'Leave game' })).toHaveAttribute('href', '/play');
  });

  it('shows the summary when the other tab finished the game before the clock ran out', async () => {
    const { api, gameId } = await playTimed(10);
    await answerRounds(api, gameId);
    await advance(10_000);

    expect(screen.getByTestId('summary')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ELSEWHERE })).not.toBeInTheDocument();
  });
});

describe('GameScreen: panorama failures', () => {
  it('replaces a location with no panorama and carries on', async () => {
    const api = withTargets(createApi(), (_roundNo, reported) =>
      reported === 0 ? { panoId: 'bad-1' } : null,
    );
    const { gameId } = await play({}, api);

    await waitFor(() => expect(api.reportBadLocation).toHaveBeenCalledTimes(1));
    expect(api.reportBadLocation).toHaveBeenCalledWith(gameId, 1);
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument());
    expect(screen.getByTestId('mock-pano').dataset.target).not.toContain('bad-1');

    await answerRound();
    expect(api.reportBadLocation).toHaveBeenCalledTimes(1);
  });

  it('gives up after replacing three locations in one round', async () => {
    const api = withTargets(createApi(), (_roundNo, reported) => ({
      panoId: `bad-${reported}`,
    }));
    const { gameId } = await startGame(api);
    renderAt(api, `/game/${gameId}`);

    const error = await screen.findByTestId('game-error');
    expect(within(error).getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
    expect(api.reportBadLocation).toHaveBeenCalledTimes(3);
  });

  it('says there is no street when the server allows no more swaps', async () => {
    const api = withTargets(createApi(), () => ({ panoId: 'bad' }));
    vi.mocked(api.reportBadLocation).mockRejectedValue(new GameError('rate_limited'));
    const { gameId } = await startGame(api);
    renderAt(api, `/game/${gameId}`);

    expect(await screen.findByTestId('game-error')).toHaveTextContent(
      'Street View has nothing to show for this round.',
    );
  });

  it('counts the three replacements for each round on its own', async () => {
    // Three bad locations, then a good one, in each of the first two rounds.
    const api = withTargets(createApi(), (roundNo, reported) =>
      reported < roundNo * 3 ? { panoId: `bad-${reported}` } : null,
    );
    await play({}, api);
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument());
    await answerRound();
    await nextRound(2);

    await waitFor(() => expect(api.reportBadLocation).toHaveBeenCalledTimes(6));
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument());
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
  });

  it('says so when Street View is down, and reports no location', async () => {
    const api = withTargets(createApi(), () => ({ panoId: 'down-1' }));
    const { gameId } = await startGame(api);
    renderAt(api, `/game/${gameId}`);

    const error = await screen.findByTestId('game-error');
    expect(within(error).getByText(DOWN_MESSAGE)).toBeInTheDocument();
    expect(api.reportBadLocation).not.toHaveBeenCalled();
  });

  const providerDown = () => act(() => panorama.fail(new PanoError('provider_down')));

  async function expectDownNotice(api: GameApi) {
    const error = await screen.findByTestId('game-error');
    expect(within(error).getByText(DOWN_MESSAGE)).toBeInTheDocument();
    expect(api.reportBadLocation).not.toHaveBeenCalled();
  }

  it('remembers a failure during the result until the next round needs the panorama', async () => {
    const { api } = await play();
    await answerRound();
    providerDown();
    expect(screen.getByTestId('round-result')).toBeInTheDocument();
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('next-button'));
    await expectDownNotice(api);
  });

  it('remembers a failure while the guess is being submitted', async () => {
    const api = createApi();
    const answer = deferred<GuessResult>();
    const { gameId } = await play({}, { ...api, submitGuess: () => answer.promise });
    placePin();
    fireEvent.click(guessButton());
    providerDown();
    await act(async () => answer.resolve(await api.submitGuess(gameId, 1, NO_GUESS)));
    expect(screen.getByTestId('round-result')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('next-button'));
    await expectDownNotice(api);
  });

  it('still shows the summary after a failure, and stops at the next game', async () => {
    const { api } = await play();
    for (let roundNo = 1; roundNo <= 5; roundNo += 1) {
      if (roundNo > 1) await nextRound(roundNo);
      await answerRound();
    }
    providerDown();
    fireEvent.click(screen.getByTestId('next-button'));
    await screen.findByTestId('summary');
    providerDown();
    expect(screen.getByTestId('summary')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('play-again'));
    await expectDownNotice(api);
  });

  it('forgets a missing panorama that is reported during the result', async () => {
    const { api } = await play();
    await answerRound();
    act(() => panorama.fail(new PanoError('not_found')));

    await nextRound(2);
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
    expect(api.reportBadLocation).not.toHaveBeenCalled();
  });
});

describe('GameScreen: leaving', () => {
  const ask = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByTestId('leave-game'));

  function expectDismissed() {
    expect(screen.queryByTestId('leave-confirm')).not.toBeInTheDocument();
    expect(screen.queryByTestId('leave-cancel')).not.toBeInTheDocument();
    expect(screen.getByTestId('leave-game')).toBeInTheDocument();
    expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 1 of 5');
  }

  it.each(['move', 'nomove', 'nmpz'] as const)('asks before it leaves, in %s', async (movement) => {
    const { router, gameId, user } = await play({ movement });
    expect(screen.queryByTestId('leave-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('leave-game')).toHaveAccessibleName('Leave game');

    await ask(user);
    expect(screen.getByRole('group', { name: 'Leave this game?' })).toContainElement(
      screen.getByTestId('leave-cancel'),
    );
    expect(router.state.location.pathname).toBe(`/game/${gameId}`);

    await user.click(screen.getByTestId('leave-confirm'));
    expect(router.state.location.pathname).toBe('/');
  });

  it('carries on with the round after "Keep playing"', async () => {
    const { user } = await play();
    await ask(user);
    await user.click(screen.getByTestId('leave-cancel'));

    expectDismissed();
    await answerRound();
  });

  it('carries on with the round after Escape, wherever the focus is', async () => {
    const { user } = await play();
    await ask(user);
    await user.keyboard('{Escape}');
    expectDismissed();

    await ask(user);
    act(() => screen.getByTestId('mock-map').focus());
    await user.keyboard('{Escape}');
    expectDismissed();
    expect(screen.getByTestId('mock-map')).toHaveFocus();
    await answerRound();
  });

  it.each(['{Enter}', ' '])('works from the keyboard with %j', async (key) => {
    const { router, user } = await play();
    act(() => screen.getByTestId('leave-game').focus());
    await user.keyboard(key);
    expect(screen.getByTestId('leave-cancel')).toHaveFocus();

    await user.keyboard(key);
    expectDismissed();
    expect(screen.getByTestId('leave-game')).toHaveFocus();

    await user.keyboard(key);
    act(() => screen.getByTestId('leave-confirm').focus());
    await user.keyboard(key);
    expect(router.state.location.pathname).toBe('/');
  });

  it('is not confirmed by Space or Enter from elsewhere', async () => {
    const { router, gameId, user } = await play();
    await ask(user);
    for (const target of [document.body, screen.getByTestId('mock-map')]) {
      press(' ', {}, target);
      press('Enter', {}, target);
    }

    expect(router.state.location.pathname).toBe(`/game/${gameId}`);
    expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 1 of 5');
  });

  it('is not confirmed by the second click of a double click, nor dismissed by a held Enter', async () => {
    const { router, gameId, user } = await play();
    await ask(user);

    fireEvent.click(screen.getByTestId('leave-confirm'), { detail: 2 });
    expect(router.state.location.pathname).toBe(`/game/${gameId}`);
    // fireEvent returns false when the default action, the press, was prevented.
    expect(press('Enter', { repeat: true }, screen.getByTestId('leave-cancel'))).toBe(false);
    expect(press('Enter', {}, screen.getByTestId('leave-cancel'))).toBe(true);
  });
});

describe('GameScreen: other ways in', () => {
  it('says so when there is no such game', async () => {
    renderAt(createApi(), '/game/missing');

    const error = await screen.findByTestId('game-error');
    expect(error).toHaveTextContent(/game not found/i);
    expect(within(error).getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
  });

  it('shows the summary of a finished game', async () => {
    const api = createApi();
    const { gameId } = await startGame(api);
    await answerRounds(api, gameId);
    renderAt(api, `/game/${gameId}`);

    const summary = within(await screen.findByTestId('summary'));
    const { totalScore } = await api.getSummary(gameId);
    expect(summary.getByTestId('summary-total')).toHaveTextContent(formatScore(totalScore));
    expect(screen.getAllByTestId('result-round')).toHaveLength(5);
  });

  it('catches up when the round was answered somewhere else', async () => {
    const { api, gameId } = await play();
    placePin();
    await api.submitGuess(gameId, 1, NO_GUESS);
    fireEvent.click(guessButton());

    await waitFor(() => expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 2 of 5'));
    expect(screen.queryByTestId('game-error')).not.toBeInTheDocument();
  });

  it('shows the summary when the game was finished somewhere else', async () => {
    const { api, gameId } = await play();
    placePin();
    await answerRounds(api, gameId);
    fireEvent.click(guessButton());

    expect(await screen.findByTestId('summary')).toBeInTheDocument();
  });

  it('moves on to another game in place, and ignores a late answer for the last one', async () => {
    const api = createApi();
    const answer = deferred<GuessResult>();
    const { gameId, router } = await play({}, { ...api, submitGuess: () => answer.promise });
    const pano = screen.getByTestId('mock-pano');
    const other = await startGame(api, { movement: 'nomove' });
    placePin();
    fireEvent.click(guessButton());

    await act(() => router.navigate(`/game/${other.gameId}`));
    await waitFor(() => expect(screen.queryByTestId('return-to-start')).not.toBeInTheDocument());
    await screen.findByTestId('hud-round');
    await act(async () => answer.resolve(await api.submitGuess(gameId, 1, NO_GUESS)));

    expect(screen.queryByTestId('round-result')).not.toBeInTheDocument();
    expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 1 of 5');
    expect(screen.getByTestId('mock-pano')).toBe(pano);
  });

  it('server_unavailable during a game shows "The game server can’t be reached. Your game is saved: reload the page to carry on."', async () => {
    const api = createApi();
    await play(
      {},
      { ...api, submitGuess: () => Promise.reject(new GameError('server_unavailable')) },
    );
    placePin();
    fireEvent.click(guessButton());

    const error = await screen.findByTestId('game-error');
    expect(
      within(error).getByText(
        'The game server can’t be reached. Your game is saved: reload the page to carry on.',
      ),
    ).toBeInTheDocument();
  });

  it('unknown_game on a UUID id says the game belongs to another player or browser', async () => {
    renderAt(createApi(), `/game/${SERVER_ID}`);

    const error = await screen.findByTestId('game-error');
    expect(error).toHaveTextContent(/game not found/i);
    expect(error).toHaveTextContent(/belongs to another player or browser/);
  });

  it('says a game made in a browser is not in this one', async () => {
    renderAt(createApi(), '/game/abc123defg');

    const error = await screen.findByTestId('game-error');
    expect(error).toHaveTextContent(/stays in the browser it was started in/);
    expect(error).not.toHaveTextContent(/another player/);
  });

  it('shows an error when the backend fails', async () => {
    const api = createApi();
    await play({}, { ...api, submitGuess: () => Promise.reject(new Error('offline')) });
    placePin();
    fireEvent.click(guessButton());

    expect(await screen.findByTestId('game-error')).toBeInTheDocument();
  });
});

describe('GameScreen: after the game', () => {
  it('plays again on the same map and settings, as often as asked', async () => {
    const settings = { movement: 'nomove', timeLimitS: 300 } as const;
    const { api, router } = await play(settings);
    const visited = new Set([router.state.location.pathname]);

    for (let games = 2; games <= 3; games += 1) {
      await playToSummary();
      fireEvent.click(screen.getByTestId('play-again'));

      await waitFor(() =>
        expect(screen.getByTestId('hud-round')).toHaveTextContent('Round 1 of 5'),
      );
      expect(screen.getByTestId('hud-score')).toHaveTextContent(/^0 points$/);
      expect(api.startGame).toHaveBeenCalledTimes(games);
      expect(api.startGame).toHaveBeenLastCalledWith(
        'central',
        { ...settings, rounds: 5 },
        undefined,
      );
      expect(visited).not.toContain(router.state.location.pathname);
      visited.add(router.state.location.pathname);
    }
  });

  it('shows the street when a new game opens where the last one ended', async () => {
    // The panorama component reports on a target once, and this one never changes.
    const street = { lat: -36.88, lng: 174.76 };
    await play(
      {},
      withTargets(createApi(), () => street),
    );
    await playToSummary();
    const resets = signal('reset');
    fireEvent.click(screen.getByTestId('play-again'));

    await screen.findByTestId('hud-round');
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument());
    expect(signal('reset')).toBeGreaterThan(resets);
  });

  it('Change map opens the picker with the finished game’s map and settings chosen', async () => {
    const api = createApi();
    const { gameId } = await api.startGame('west', {
      movement: 'nmpz',
      timeLimitS: 30,
      rounds: 5,
    });
    await answerRounds(api, gameId);
    const router = renderAt(api, `/game/${gameId}`, <PlayPage />);
    await screen.findByTestId('summary');

    await userEvent.setup().click(screen.getByTestId('change-map'));

    expect(router.state.location.pathname).toBe('/play');
    expect(await screen.findByTestId('map-card-west')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('map-card-auckland')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('movement-nmpz')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('timer-select')).toHaveValue('30');
  });

  /** Opens the summary of a finished game, with what a server would add to it. */
  async function openSummary(extra: Partial<GameSummary> = {}) {
    const local = createApi();
    const api: GameApi = {
      ...local,
      getSummary: async (gameId) => ({ ...(await local.getSummary(gameId)), ...extra }),
    };
    const { gameId } = await startGame(api);
    await answerRounds(api, gameId);
    renderAt(api, `/game/${gameId}`);
    return within(await screen.findByTestId('summary'));
  }

  it('the summary shows XP gained and each new badge by name', async () => {
    const summary = await openSummary({
      xpGained: 1203,
      newBadges: [
        { slug: 'first_game', name: 'First game', description: 'Finish a game.' },
        { slug: 'big_game', name: 'Big game', description: 'Score 20,000 in one game.' },
      ],
    });

    expect(summary.getByTestId('summary-xp')).toHaveTextContent('+1,203 XP');
    const badges = summary.getAllByTestId('summary-badge');
    expect(badges).toHaveLength(2);
    expect(badges[0]).toHaveTextContent('First game');
    expect(badges[1]).toHaveTextContent('Big game');
  });

  it('the summary shows XP with no badge list when there is no new badge', async () => {
    const summary = await openSummary({ xpGained: 0, newBadges: [] });

    expect(summary.getByTestId('summary-xp')).toHaveTextContent('+0 XP');
    expect(summary.queryByRole('list', { name: 'New badges' })).not.toBeInTheDocument();
  });

  it.each([
    ['daily', 'dayy2345', '/c/dayy2345'], // the day it was for, which may not be today
    ['challenge', 'abcd2345', '/c/abcd2345'],
  ] as const)(
    'the summary of a %s game links to how everyone did, in place of Play again',
    async (mode, challengeSlug, path) => {
      const summary = await openSummary({ mode, challengeSlug });

      const link = summary.getByTestId('summary-results');
      expect(link).toHaveAccessibleName('See how everyone did');
      expect(link).toHaveAttribute('href', path);
      expect(summary.queryByTestId('play-again')).not.toBeInTheDocument();
      expect(summary.getByTestId('change-map')).toBeInTheDocument();
      // It takes the place of Play again for the keyboard too.
      await waitFor(() => expect(link).toHaveFocus());
    },
  );

  it.each([
    [undefined, 'Solo game'],
    ['classic', 'Solo game'],
    ['daily', 'Daily challenge'],
    ['challenge', 'Challenge'],
  ] as const)('the heading and the title of a %s game say "%s"', async (mode, name) => {
    await openSummary({ mode, challengeSlug: 'abcd2345' });

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(`${name}, Central Isthmus`);
    // The title is set by an effect, which can run after the heading is there.
    await waitFor(() => expect(document.title).toBe(`${name} | Pinpoint AKL`));
  });

  it('a game kept in the browser says so, where there is a server that it is missing from', async () => {
    const api = createApi();
    const { gameId } = await startGame(api);
    const offline = fakeOnline({
      getProfile: () => Promise.reject(new GameError('server_unavailable')),
    });
    renderAt(api, `/game/${gameId}`, undefined, offline);
    await screen.findByTestId('hud-round');
    expect(screen.getByTestId('hud-local')).toHaveTextContent('Saved in this browser only');

    expect(within(await playToSummary()).getByTestId('summary-local')).toHaveTextContent(
      'This game is saved only in this browser. It earns no XP and isn’t on the leaderboards.',
    );
  });

  it('a game kept in the browser says nothing of it where there is no server', async () => {
    await play();
    expect(screen.queryByTestId('hud-local')).not.toBeInTheDocument();

    expect(within(await playToSummary()).queryByTestId('summary-local')).not.toBeInTheDocument();
  });

  it('the summary of a classic server game still offers Play again', async () => {
    const summary = await openSummary({ mode: 'classic', challengeSlug: null });

    expect(summary.getByTestId('play-again')).toBeInTheDocument();
    expect(summary.queryByTestId('summary-results')).not.toBeInTheDocument();
  });

  it('the summary of a local game shows neither', async () => {
    const summary = await openSummary();

    expect(summary.queryByTestId('summary-xp')).not.toBeInTheDocument();
    expect(summary.queryByTestId('summary-badge')).not.toBeInTheDocument();
  });

  it('the result screen has a Leave game link to /play', async () => {
    const { router, user } = await play();
    await answerRound();
    const leave = screen.getByTestId('result-leave');
    expect(leave).toHaveAccessibleName('Leave game');
    expect(leave).toHaveAttribute('href', '/play');

    await user.click(leave);

    expect(router.state.location.pathname).toBe('/play');
  });

  it('is not left by the second click of a double click on the guess button', async () => {
    const { router, gameId } = await play();
    await answerRound();

    fireEvent.click(screen.getByTestId('result-leave'), { detail: 2 });
    await act(async () => {});

    expect(router.state.location.pathname).toBe(`/game/${gameId}`);
  });
});

describe('GameScreen: view controls', () => {
  it('shows which way the player is facing', async () => {
    const { api, gameId } = await play();
    const { heading } = await api.getRound(gameId);
    expect(screen.getByTestId('compass')).toHaveAccessibleName(
      `Facing ${compassPoint(heading).name}. Turn to face north`,
    );
  });

  it('offers a way back to the start when the player can walk', async () => {
    await play({ movement: 'move' });
    const before = signal('reset');
    fireEvent.click(screen.getByTestId('return-to-start'));
    expect(signal('reset')).toBeGreaterThan(before);
  });

  it('has no way back to the start when the player cannot walk', async () => {
    await play({ movement: 'nomove' });
    expect(screen.queryByTestId('return-to-start')).not.toBeInTheDocument();

    const before = signal('reset');
    press('r');
    expect(signal('reset')).toBe(before);
  });

  it('returns to the start with R', async () => {
    await play();
    const before = signal('reset');
    press('r');
    press('R'); // Caps Lock
    expect(signal('reset')).toBe(before + 2);
  });

  it.each(['move', 'nomove'] as const)(
    'faces north with N and the compass in %s',
    async (movement) => {
      await play({ movement });
      const before = signal('north');
      press('n');
      expect(signal('north')).toBe(before + 1);
      fireEvent.click(screen.getByTestId('compass'));
      expect(signal('north')).toBe(before + 2);
    },
  );

  it('turns nothing when the view is fixed', async () => {
    await play({ movement: 'nmpz' });
    const before = [signal('reset'), signal('north')];
    press('r');
    press('n');
    fireEvent.click(screen.getByTestId('compass'));
    expect([signal('reset'), signal('north')]).toEqual(before);
    expect(screen.queryByTestId('return-to-start')).not.toBeInTheDocument();
  });

  it('leaves browser shortcuts and held keys alone', async () => {
    await play();
    placePin();
    const before = [signal('reset'), signal('north')];
    press('r', { ctrlKey: true });
    press('r', { metaKey: true });
    press('n', { altKey: true });
    press('n', { repeat: true });
    press('Enter', { repeat: true });
    press('Enter', { ctrlKey: true });
    press(' ', { shiftKey: true });
    press('R', { shiftKey: true });
    expect([signal('reset'), signal('north')]).toEqual(before);
    expect(screen.queryByTestId('round-result')).not.toBeInTheDocument();
    expect(guessButton()).toBeEnabled();
  });
});

describe('GameScreen: stepping back and marking', () => {
  const step = () => screen.getByTestId('mock-pano').getAttribute('data-step');
  const walk = () => fireEvent.click(screen.getByTestId('mock-walk'));

  it('Z and C press the same as the buttons, and do nothing with Ctrl held or in a text field', async () => {
    await play();
    walk();
    press('c'); // marks 1
    walk();
    walk();
    expect(step()).toBe('3');
    expect(screen.getByTestId('mark-spot')).toHaveAccessibleName('Back to your mark');

    press('z', { ctrlKey: true });
    press('c', { ctrlKey: true });
    const field = document.createElement('input');
    document.body.append(field);
    press('z', {}, field);
    press('c', {}, field);
    press('r', {}, field);
    field.remove();
    expect(step()).toBe('3');

    press('z');
    expect(step()).toBe('2');
    fireEvent.click(screen.getByTestId('step-back'));
    expect(step()).toBe('1');
    walk();
    press('c');
    expect(step()).toBe('1');
    expect(screen.getByText('Back at your mark.')).toBeInTheDocument();
    press('Z'); // Caps Lock
    expect(step()).toBe('2');
    fireEvent.click(screen.getByTestId('mark-spot'));
    expect(screen.getByTestId('mark-spot')).toHaveAccessibleName('Back to your mark');
  });

  it.each(['nomove', 'nmpz'] as const)(
    'the buttons are not there in No moving and Fixed view: %s',
    async (movement) => {
      await play({ movement });
      for (const id of ['return-to-start', 'step-back', 'mark-spot', 'mock-walk']) {
        expect(screen.queryByTestId(id)).not.toBeInTheDocument();
      }
      press('z');
      press('c');
      expect(screen.queryByText('Spot marked.')).not.toBeInTheDocument();
    },
  );

  it('begins each round with nothing to step back to and no mark', async () => {
    await play();
    walk();
    press('c');
    expect(screen.getByTestId('step-back')).toHaveAttribute('aria-disabled', 'false');

    await answerRound();
    await nextRound(2);

    // The sample view starts again in an effect, which can run after the round is there.
    await waitFor(() => expect(step()).toBe('0'));
    expect(screen.getByTestId('step-back')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('mark-spot')).toHaveAccessibleName('Mark this spot');
  });
});

describe('GameScreen: main button', () => {
  it.each(['Enter', ' '])('is pressed by %j in every phase', async (key) => {
    const { router } = await play();
    const first = router.state.location.pathname;
    press(key); // no pin yet
    expect(screen.queryByTestId('round-result')).not.toBeInTheDocument();

    for (let roundNo = 1; roundNo <= 5; roundNo += 1) {
      await waitFor(() =>
        expect(screen.getByTestId('hud-round')).toHaveTextContent(`${roundNo} of 5`),
      );
      placePin();
      press(key);
      await screen.findByTestId('round-result');
      press(key);
    }
    await screen.findByTestId('summary');
    press(key);
    await screen.findByTestId('hud-round');
    expect(router.state.location.pathname).not.toBe(first);
  });

  it.each(['Enter', ' '])('is pressed by %j when it is a link, in the summary', async (key) => {
    const local = createApi();
    const api: GameApi = {
      ...local,
      getSummary: async (gameId) => ({
        ...(await local.getSummary(gameId)),
        mode: 'challenge',
        challengeSlug: 'abcd2345',
      }),
    };
    const { gameId } = await startGame(api);
    await answerRounds(api, gameId);
    const router = renderAt(api, `/game/${gameId}`);
    await waitFor(() => expect(screen.getByTestId('summary-results')).toHaveFocus());

    await userEvent.setup().keyboard(key === 'Enter' ? '{Enter}' : ' ');

    await waitFor(() => expect(router.state.location.pathname).toBe('/c/abcd2345'));
  });

  it('is left alone when the key belongs to another control', async () => {
    const { api } = await play();
    placePin();
    for (const id of [
      'compass',
      'return-to-start',
      'step-back',
      'mark-spot',
      'leave-game',
      'guess-button',
    ]) {
      press('Enter', {}, screen.getByTestId(id));
      press(' ', {}, screen.getByTestId(id));
    }
    await act(async () => {});
    expect(api.submitGuess).not.toHaveBeenCalled();
  });

  /** Puts an element inside one of the views, as Google does, and gives it the key. */
  function pressInside(view: string, html: string, key: string) {
    const holder = document.createElement('div');
    holder.innerHTML = html;
    screen.getByTestId(view).append(holder);
    press(key, {}, holder.firstElementChild!);
    holder.remove();
  }

  it.each([
    ['mock-map', ' '],
    ['mock-map', 'Enter'],
    ['mock-pano', ' '],
    ['mock-pano', 'Enter'],
  ])('is pressed from a plain element inside %s by %j', async (view, key) => {
    const { api } = await play();
    placePin();
    pressInside(view, '<div tabindex="0"></div>', key);

    expect(await screen.findByTestId('round-result')).toBeInTheDocument();
    expect(api.submitGuess).toHaveBeenCalledTimes(1);
  });

  it.each([
    '<button></button>',
    '<a href="#terms"></a>',
    '<input>',
    '<select></select>',
    '<textarea></textarea>',
    '<summary></summary>',
    '<div role="button"></div>',
    '<div role="link"></div>',
    '<div contenteditable="true"></div>',
  ])('leaves the key to %s inside a view', async (html) => {
    const { api } = await play();
    placePin();
    for (const view of ['mock-map', 'mock-pano']) {
      pressInside(view, html, ' ');
      pressInside(view, html, 'Enter');
    }
    await act(async () => {});
    expect(api.submitGuess).not.toHaveBeenCalled();
  });

  it('does not press the next button with the key still held from the guess', async () => {
    await play();
    await answerRound();

    // fireEvent returns false when the default action, the press, was prevented.
    expect(press('Enter', { repeat: true }, screen.getByTestId('next-button'))).toBe(false);
    expect(press('Enter', {}, screen.getByTestId('next-button'))).toBe(true);
  });

  it('takes the focus as each phase begins', async () => {
    await play();
    // With no pin there is no button to press yet.
    await waitFor(() => expect(screen.getByTestId('hud-round')).toHaveFocus());

    await answerRound();
    await waitFor(() => expect(screen.getByTestId('next-button')).toHaveFocus());
    await nextRound(2);
    await waitFor(() => expect(screen.getByTestId('hud-round')).toHaveFocus());
  });

  it('takes the focus in the summary', async () => {
    await play();
    await playToSummary();
    await waitFor(() => expect(screen.getByTestId('play-again')).toHaveFocus());
  });

  it('announces the result politely', async () => {
    await play();
    const announcer = screen.getByRole('status');
    await waitFor(() => expect(announcer).toBeEmptyDOMElement());

    await answerRound();
    const score = screen.getByTestId('result-score').textContent ?? '';
    expect(screen.getByRole('status')).toBe(announcer);
    expect(announcer).toHaveTextContent(screen.getByTestId('result-distance').textContent ?? '');
    expect(announcer).toHaveTextContent(score);
  });

  it('announces the final score', async () => {
    const { api, gameId } = await play();
    await playToSummary();
    const { totalScore } = await api.getSummary(gameId);

    expect(screen.getByRole('status')).toHaveTextContent(
      `Final score: ${formatScore(totalScore)} out of 25,000.`,
    );
  });

  it('announces the wait for a street until it shows', async () => {
    const api = createApi();
    const replacement = deferred<RoundInfo>();
    const waiting = {
      ...withTargets(api, () => ({ panoId: 'bad-1' })),
      reportBadLocation: () => replacement.promise,
    };
    const { gameId } = await play({}, waiting);
    const announcer = screen.getByRole('status');
    expect(announcer).toHaveTextContent(LOADING);

    await act(async () => replacement.resolve(await api.getRound(gameId)));
    expect(screen.getByRole('status')).toBe(announcer);
    expect(announcer).toBeEmptyDOMElement();
  });

  it('announces that the pin is placed', async () => {
    await play();
    const hint = screen.getByText('Pin where you think you’re standing.');
    expect(hint).toHaveAttribute('aria-live', 'polite');

    placePin();
    expect(hint).toHaveTextContent('Pin placed. You can still move it.');
  });
});
