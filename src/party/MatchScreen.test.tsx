import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchState, PartyApi, PartyState } from '../lib/partyTypes';
import {
  GameError,
  PanoError,
  type GuessMapProps,
  type PanoViewProps,
  type ResultMapProps,
} from '../lib/types';
import { deferred, fakeParty } from '../test/helpers';
import { PartyProvider } from './context';
import {
  iso,
  matchState,
  overState,
  partyWith,
  player,
  PLAYERS,
  resultsState,
  START,
} from './match/testMatch';
import { MatchScreen } from './MatchScreen';
import { modePanels, type ModeProps } from './modes';
import { useLobby } from './useLobby';

vi.mock('../app/config', () => ({ config: { mapsProvider: 'mock', googleMapsApiKey: null } }));

// The sample views, with a count of how often each is made and what each was last given.
const views = vi.hoisted(() => ({
  mounts: { pano: 0, guess: 0, result: 0 },
  pano: null as PanoViewProps | null,
  silent: false, // whether the panorama keeps what it finds to itself
  result: null as ResultMapProps | null,
}));
vi.mock('../pano', async (importOriginal) => {
  const { PanoView } = await importOriginal<typeof import('../pano')>();
  return {
    PanoView: (props: PanoViewProps) => {
      useEffect(() => void (views.mounts.pano += 1), []);
      useEffect(() => void (views.pano = props));
      const quiet = { ...props, onReady: undefined, onError: undefined };
      return <PanoView {...(views.silent ? quiet : props)} />;
    },
  };
});
vi.mock('../map', async (importOriginal) => {
  const { GuessMap, ResultMap } = await importOriginal<typeof import('../map')>();
  return {
    GuessMap: (props: GuessMapProps) => {
      useEffect(() => void (views.mounts.guess += 1), []);
      return <GuessMap {...props} />;
    },
    ResultMap: (props: ResultMapProps) => {
      useEffect(() => void (views.mounts.result += 1), []);
      useEffect(() => void (views.result = props));
      return <ResultMap {...props} />;
    },
  };
});

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  views.mounts = { pano: 0, guess: 0, result: 0 };
  views.silent = false;
});
afterEach(() => {
  vi.useRealTimers();
  delete modePanels.classic;
});

type Props = Parameters<typeof MatchScreen>[0];
type Who = Parameters<typeof partyWith>[1];

/** The screen showing a match, and a way to show it the next snapshot. */
function show(match: MatchState | null, who: Who = {}, overrides: Partial<Props> = {}) {
  const actions = {
    guess: vi.fn(),
    reportBad: vi.fn(),
    rematch: vi.fn(),
    claimHost: vi.fn(),
    react: vi.fn(),
    leave: vi.fn().mockResolvedValue(undefined),
  };
  const screenFor = (next: MatchState | null, nextOverrides: Partial<Props>) => (
    <MemoryRouter>
      <MatchScreen
        state={partyWith(next, who)}
        offsetMs={0}
        onlineIds={[]}
        reactions={[]}
        unreachable={false}
        busy={false}
        actionError={null}
        reactError={null}
        actions={actions}
        hidden={next === null}
        {...nextOverrides}
      />
    </MemoryRouter>
  );
  const { rerender } = render(screenFor(match, overrides));
  return {
    ...actions,
    update: (next: MatchState | null, nextOverrides: Partial<Props> = {}) =>
      rerender(screenFor(next, nextOverrides)),
  };
}

const guessMap = () => screen.getByTestId('mock-map');
const placePin = () => fireEvent.click(guessMap());
const guessButton = () => screen.getByTestId('match-guess');
/** What the screen last told a screen reader. */
const announced = () => screen.getByTestId('match-status').textContent;
const shownPano = () => JSON.parse(screen.getByTestId('mock-pano').dataset.target ?? '') as unknown;
const MY_GUESS = { lat: -36.85, lng: 174.765 };

describe('MatchScreen: guessing', () => {
  it('shows the street to everyone, with the movement of the settings', () => {
    show(matchState({ settings: { movement: 'nmpz', timeLimitS: 60, rounds: 5 } }));

    expect(shownPano()).toEqual({ panoId: 'm1-pano1' });
    expect(views.pano).toMatchObject({ movement: 'nmpz', heading: 90 });
    expect(screen.queryByTestId('mock-result-map')).not.toBeInTheDocument();
  });

  it('has the round, the clock and the players on it', () => {
    show(
      matchState({ roundNo: 2, players: [player(1), player(2, { hasGuessed: true }), player(3)] }),
      {},
      { offsetMs: -10_000 },
    );

    expect(screen.getByTestId('match-round')).toHaveTextContent('Round 2 of 5');
    expect(screen.getByTestId('match-clock')).toHaveTextContent('0:40');
    expect(screen.getAllByTestId('match-player')).toHaveLength(3);
    expect(screen.getAllByText('has guessed')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Live Classic, City Centre',
    );
    expect(screen.getByTestId('match-round')).toHaveFocus();
  });

  it('has the round alone where there is no last one', () => {
    show(matchState({ mode: 'last_standing', roundNo: 7, totalRounds: null }));
    expect(screen.getByTestId('match-round')).toHaveTextContent(/^Round 7$/);
  });

  it('takes a guess once a pin is placed', () => {
    const { guess } = show(matchState());
    expect(guessButton()).toBeDisabled();

    placePin();
    expect(guessButton()).toBeEnabled();
    fireEvent.click(guessButton());

    expect(guess).toHaveBeenCalledOnce();
    const { bounds } = matchState().map;
    expect(guess.mock.calls[0][0].lat).toBeCloseTo((bounds.south + bounds.north) / 2, 2);
  });

  it.each(['Enter', ' '])('takes the guess with the key "%s"', (key) => {
    const { guess } = show(matchState());

    fireEvent.keyDown(document.body, { key });
    expect(guess).not.toHaveBeenCalled();
    placePin();
    fireEvent.keyDown(document.body, { key });
    expect(guess).toHaveBeenCalledOnce();
    fireEvent.keyDown(screen.getByTestId('reaction-gg'), { key }); // that is its own button
    expect(guess).toHaveBeenCalledOnce();
  });

  it('then waits for the others with the pin locked', () => {
    const { guess, update } = show(matchState());
    placePin();
    const toggle = screen.getByRole('button', { name: 'Open map' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    update(
      matchState({
        myGuess: MY_GUESS,
        players: [player(1, { hasGuessed: true }), ...PLAYERS.slice(1)],
      }),
    );

    expect(guessButton()).toHaveTextContent('Waiting for the others…');
    expect(announced()).toBe('Waiting for the others…');
    expect(guessMap()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('guess-pin')).toBeInTheDocument();
    // On a phone the map is put away, and the words have the row to themselves.
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveClass('hidden!');
    fireEvent.click(guessButton());
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(guess).not.toHaveBeenCalled();
  });

  it('keeps the view and the pin where they are when a snapshot changes neither', () => {
    const { update } = show(matchState());
    placePin();
    const { resetSignal } = views.pano!;

    update(matchState({ deadline: iso(START + 15_000), players: [...PLAYERS] }));

    expect(views.pano!.resetSignal).toBe(resetSignal);
    expect(screen.getByTestId('guess-pin')).toBeInTheDocument();
    expect(screen.getByTestId('match-clock')).toHaveTextContent('0:15');
  });

  it('holds a guess back while something else is under way, and never past its round', () => {
    const { guess, update } = show(matchState(), {}, { busy: true });
    placePin();
    fireEvent.click(guessButton());
    expect(guess).not.toHaveBeenCalled();
    update(matchState());
    expect(guess).toHaveBeenCalledOnce();

    update(matchState(), { busy: true });
    fireEvent.click(guessButton());
    update(matchState({ roundNo: 2 }));
    expect(guess).toHaveBeenCalledOnce();
  });

  it('says when a guess could not be sent, until the round is over', () => {
    const { update } = show(matchState());
    placePin();
    fireEvent.click(guessButton());
    update(matchState(), { actionError: 'server_unavailable' });

    expect(screen.getByRole('alert')).toHaveTextContent('The game server can’t be reached.');
    expect(guessButton()).toBeEnabled();

    update(matchState({ roundNo: 2 }), { actionError: 'server_unavailable' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('forgets that failure once the guess turns out to be in', () => {
    const { update } = show(matchState());
    placePin();
    fireEvent.click(guessButton());
    update(matchState(), { actionError: 'server_unavailable' });
    expect(screen.getByRole('alert')).toBeInTheDocument();

    update(matchState({ myGuess: MY_GUESS }), { actionError: 'server_unavailable' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends a guess before a report that waits with it', () => {
    const { guess, reportBad, update } = show(
      matchState({ target: { panoId: 'bad-1' } }),
      {},
      { busy: true },
    );
    placePin();
    fireEvent.click(guessButton());
    update(matchState({ target: { panoId: 'bad-1' } }));

    const [guessedAt] = guess.mock.invocationCallOrder;
    expect(guessedAt).toBeLessThan(reportBad.mock.invocationCallOrder[0]);
  });

  it.each([
    ['not in the match', { iAmIn: false }, 'p1'],
    ['eliminated', { players: [player(1, { eliminatedRound: 1 }), ...PLAYERS.slice(1)] }, 'p1'],
    ['a newcomer', { iAmIn: false }, 'p5'],
  ])('a player who is %s watches', (_, overrides, me) => {
    const { guess } = show(matchState(overrides), { me });

    expect(screen.getByTestId('mock-pano')).toBeVisible();
    expect(screen.getAllByTestId('match-player')).toHaveLength(4);
    expect(screen.getByText('You’re watching this round.')).toBeVisible();
    expect(screen.queryByTestId('match-guess')).not.toBeInTheDocument();
    expect(views.mounts.guess).toBe(0);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(guess).not.toHaveBeenCalled();
  });
});

describe('MatchScreen: when the clock runs out', () => {
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('the pin that was placed is the guess, once, by the server’s clock', async () => {
    const { guess, update } = show(matchState(), {}, { offsetMs: -5_000 });
    placePin();
    await advance(34_999);
    expect(guess).not.toHaveBeenCalled();
    await advance(1);
    expect(guess).toHaveBeenCalledOnce();

    // Another snapshot of the round, and a better idea of the time, send nothing more.
    update(matchState({ players: [...PLAYERS] }), { offsetMs: -4_000 });
    await advance(5_000);
    expect(guess).toHaveBeenCalledOnce();
  });

  it('a guess that is on its way is not sent again', async () => {
    const { guess, update } = show(matchState());
    placePin();
    fireEvent.click(guessButton());
    update(matchState(), { busy: true });
    await advance(31_000);
    expect(guess).toHaveBeenCalledOnce();
  });

  it('a guess that failed before is sent again', async () => {
    const { guess, update } = show(matchState());
    placePin();
    fireEvent.click(guessButton());
    update(matchState(), { actionError: 'server_unavailable' });
    await advance(30_000);
    expect(guess).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['no pin', (): void => {}, matchState()],
    ['a guess that is in', placePin, matchState({ myGuess: MY_GUESS })],
    ['the round resolved', placePin, resultsState()],
    ['the player out of the match', placePin, matchState({ iAmIn: false })],
  ])('with %s, nothing is sent', async (_, prepare, next) => {
    const { guess, update } = show(matchState());
    prepare();
    update(next);
    await advance(40_000);
    expect(guess).not.toHaveBeenCalled();
  });

  it('a deadline that is brought forward takes the guess with it', async () => {
    const { guess, update } = show(matchState());
    placePin();
    update(matchState({ deadline: iso(START + 15_000) }));
    await advance(14_999);
    expect(guess).not.toHaveBeenCalled();
    await advance(1);
    expect(guess).toHaveBeenCalledOnce();
  });
});

describe('MatchScreen: a server that does not answer', () => {
  const LOST = 'The game server can’t be reached. Trying again…';

  it.each([
    ['a round', matchState()],
    ['a guess that is in', matchState({ myGuess: MY_GUESS })],
    ['the results', resultsState()],
    ['the final standings', overState()],
  ])('is said so during %s, until it answers again', (_, match) => {
    const { update } = show(match);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    update(match, { unreachable: true });
    expect(screen.getByRole('alert')).toHaveTextContent(LOST);
    update(match);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('MatchScreen: leaving', () => {
  it.each([
    ['a round', matchState()],
    ['a round one only watches', matchState({ iAmIn: false })],
    ['the results', resultsState()],
  ])('is possible during %s, once confirmed', async (_, match) => {
    const { leave } = show(match);
    fireEvent.click(screen.getByRole('button', { name: 'Leave party' }));
    expect(leave).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Leave' })));
    expect(leave).toHaveBeenCalledOnce();
  });
});

describe('MatchScreen: a street that cannot be shown', () => {
  const NOTHING = 'Street View has nothing to show here. Pin your best guess.';
  const bad = (panoId: string, overrides = {}) =>
    matchState({ target: { panoId }, ...overrides });

  it('is reported once for each round and location', () => {
    const { reportBad, update } = show(bad('bad-1'));
    expect(reportBad).toHaveBeenCalledTimes(1);

    update(bad('bad-1'));
    act(() => views.pano!.onError?.(new PanoError('not_found')));
    expect(reportBad).toHaveBeenCalledTimes(1);

    update(bad('bad-2'));
    expect(reportBad).toHaveBeenCalledTimes(2);
    update(bad('bad-2', { roundNo: 2 }));
    expect(reportBad).toHaveBeenCalledTimes(3);
  });

  it('waits its turn to be reported', () => {
    const { reportBad, update } = show(bad('bad-1'), {}, { busy: true });
    expect(reportBad).not.toHaveBeenCalled();
    update(bad('bad-1'));
    expect(reportBad).toHaveBeenCalledOnce();
  });

  it('leaves the player to guess without it once the server will change it no more', () => {
    const { update } = show(bad('bad-1'));
    update(bad('bad-1'), { actionError: 'rate_limited' });

    expect(screen.getByTestId('match-no-street')).toHaveTextContent(NOTHING);
    expect(announced()).toBe(NOTHING);
    expect(screen.queryByText('Slow down a moment.')).not.toBeInTheDocument();
    placePin();
    expect(guessButton()).toBeEnabled();
  });

  it('stops asking for a pin once the guess is in', () => {
    const { update } = show(bad('bad-1'));
    update(bad('bad-1', { myGuess: MY_GUESS }));

    expect(screen.getByTestId('match-no-street')).toHaveTextContent(
      /^Street View has nothing to show here\.$/,
    );
  });

  it('gives way to the street that replaces it, with the pin taken back', () => {
    const { update } = show(bad('bad-1'));
    placePin();
    update(bad('good-1'));

    expect(screen.queryByTestId('match-no-street')).not.toBeInTheDocument();
    expect(screen.queryByTestId('guess-pin')).not.toBeInTheDocument();
    expect(screen.getByTestId('mock-pano')).toBeVisible();
  });

  it('is not reported by one who only watches', () => {
    const { reportBad } = show(bad('bad-1', { iAmIn: false }));
    expect(reportBad).not.toHaveBeenCalled();
    expect(screen.getByTestId('match-no-street')).toHaveTextContent(
      /^Street View has nothing to show here\.$/,
    );
  });

  it('does not take the blame for Google Maps, which stays down in later rounds until it shows a street', () => {
    const DOWN = 'Google Maps couldn’t load. Check your connection, then reload the page.';
    // The panorama says so once, and then nothing more, as Google's does when its script is blocked.
    const { reportBad, update } = show(matchState());
    act(() => views.pano!.onError?.(new PanoError('provider_down')));
    expect(reportBad).not.toHaveBeenCalled();
    expect(screen.getByTestId('match-no-street')).toHaveTextContent(DOWN);
    expect(announced()).toBe(DOWN);

    update(resultsState());
    expect(screen.queryByTestId('match-no-street')).not.toBeInTheDocument();
    views.silent = true;
    update(matchState({ roundNo: 2 }));
    expect(screen.getByTestId('match-no-street')).toHaveTextContent(DOWN);
    expect(screen.queryByText('Finding your street…')).not.toBeInTheDocument();

    act(() => views.pano!.onReady?.());
    expect(screen.queryByTestId('match-no-street')).not.toBeInTheDocument();
  });
});

describe('MatchScreen: results', () => {
  it('maps the answer and every pin in its player’s colour, with their initial', () => {
    show(resultsState());

    const { actual, guesses } = resultsState().result!;
    const pin = (n: number, label: string) => ({
      actual,
      guess: guesses[n - 1].guess,
      label,
      color: `var(--color-player-${n})`,
    });
    expect(views.result?.rounds).toEqual([
      pin(1, 'T'),
      pin(2, 'K'),
      // With no pin the label would sit on the answer.
      { ...pin(3, 'R'), label: undefined },
      pin(4, 'W'),
    ]);
    expect(screen.getAllByTestId('result-guess')).toHaveLength(3);
  });

  it('lists the round and counts down to the next', () => {
    show(resultsState());

    expect(screen.getAllByTestId('match-result-row')).toHaveLength(4);
    expect(screen.getByText('Next round in 8')).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Round 1 of 5' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Guess' })).not.toBeInTheDocument();
  });
});

describe('MatchScreen: the suburb of Suburb Survival', () => {
  const square = [
    { lat: -36.84, lng: 174.75 },
    { lat: -36.84, lng: 174.77 },
    { lat: -36.86, lng: 174.77 },
    { lat: -36.86, lng: 174.75 },
  ];
  const withSuburb = (mode: MatchState['mode']) =>
    resultsState({
      mode,
      result: { ...resultsState().result!, actualSuburb: { id: 's1', name: 'Ponsonby', paths: [square] } },
    });

  it('is outlined on the result map', () => {
    show(withSuburb('survival'));

    expect(views.result?.areas).toEqual([{ paths: [square] }]);
    expect(screen.getByTestId('map-area')).toBeInTheDocument();
  });

  it('is not outlined in another mode', () => {
    show(withSuburb('classic'));

    expect(screen.queryByTestId('map-area')).not.toBeInTheDocument();
  });
});

describe('MatchScreen: the end', () => {
  it('has the standings, who won and the XP', () => {
    show(overState({ winners: ['p1'], xpGained: 200 }));

    expect(screen.getByTestId('match-final')).toBeInTheDocument();
    const heading = screen.getByRole('heading', { level: 2, name: 'You won!' });
    expect(heading).toHaveFocus(); // not the button, which a key meant for a guess would press
    expect(screen.getByText('+200 XP')).toBeInTheDocument();
  });

  it('takes the host back to the lobby', () => {
    const { rematch } = show(overState());
    fireEvent.click(screen.getByTestId('match-rematch'));
    expect(rematch).toHaveBeenCalledOnce();
  });

  it('has the others wait for the host by name', () => {
    show(overState(), { me: 'p1', host: 'p5' });
    expect(screen.getByText('Waiting for Pīwakawaka…')).toBeInTheDocument();
  });

  it('lets another player take over from a host who is away', () => {
    const { claimHost } = show(overState(), { host: 'p2', lobby: { hostAway: true } });
    fireEvent.click(screen.getByTestId('claim-host'));
    expect(claimHost).toHaveBeenCalledOnce();
  });

  it('lets anyone leave', async () => {
    const { leave } = show(overState(), { host: 'p2' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Leave party' })));
    expect(leave).toHaveBeenCalledOnce();
  });
});

describe('MatchScreen: reactions', () => {
  it('sends one, and shows those that come with the sender’s name, in every phase', () => {
    const { react, update } = show(matchState());
    fireEvent.click(screen.getByTestId('reaction-wow'));
    expect(react.mock.calls).toEqual([['wow']]);

    const reactions: Props['reactions'] = [
      { id: 1, playerId: 'p2', kind: 'wave' },
      { id: 2, playerId: 'p5', kind: 'ha' }, // in the lobby but not in the match
    ];
    for (const match of [matchState(), resultsState(), overState()]) {
      update(match, { reactions });
      expect(screen.getByTestId('reactions')).toHaveTextContent('Kererū: WavePīwakawaka: Ha');
    }
  });

  it('says why one was refused', () => {
    const { update } = show(matchState());
    update(matchState(), { reactError: 'rate_limited' });

    expect(screen.getByText('Slow down a moment.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the focus through a change of phase', () => {
    const { update } = show(matchState());
    screen.getByTestId('reaction-gg').focus();
    update(resultsState());
    expect(screen.getByTestId('reaction-gg')).toHaveFocus();
  });
});

describe('MatchScreen: presses that overlap', () => {
  /** The screen in a real lobby, where each request stays under way until the test answers it. */
  async function play(first: MatchState) {
    const guesses: ReturnType<typeof deferred<PartyState>>[] = [];
    const reports: ReturnType<typeof deferred<PartyState>>[] = [];
    const reacts: ReturnType<typeof deferred<void>>[] = [];
    const hold = <T,>(held: ReturnType<typeof deferred<T>>[]) => {
      held.push(deferred<T>());
      return held[held.length - 1].promise;
    };
    const guess = vi.fn<PartyApi['guess']>(() => hold(guesses));
    const reportBad = vi.fn<PartyApi['reportBad']>(() => hold(reports));
    const react = vi.fn<PartyApi['react']>(() => hold(reacts));
    const party = fakeParty({ joinLobby: async () => partyWith(first), guess, reportBad, react });

    function InLobby() {
      const { view, ...rest } = useLobby('ABC234');
      return view.status === 'ready' ? <MatchScreen {...view} {...rest} /> : null;
    }
    await act(async () => {
      render(
        <MemoryRouter>
          <PartyProvider api={party}>
            <InLobby />
          </PartyProvider>
        </MemoryRouter>,
      );
    });
    return { guess, reportBad, react, guesses, reports, reacts };
  }

  const press = (testId: string) => fireEvent.click(screen.getByTestId(testId));
  const refuse = (held: { reject: (reason: unknown) => void }, error: GameError) =>
    act(async () => held.reject(error));
  const answer = <T,>(held: { resolve: (value: T) => void }, value: T) =>
    act(async () => held.resolve(value));
  const UNREACHABLE = 'The game server can’t be reached.';

  it('a guess is sent at once whatever a reaction is doing, and is not lost with it', async () => {
    const { guess, guesses, react, reacts } = await play(matchState());
    placePin();
    press('reaction-wow');
    press('match-guess');

    expect(react).toHaveBeenCalledOnce();
    expect(guess).toHaveBeenCalledOnce();
    expect(guessButton()).toHaveAttribute('aria-busy', 'true');
    await refuse(reacts[0], new GameError('rate_limited'));
    expect(guessButton()).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Slow down a moment.')).toBeInTheDocument();

    await answer(guesses[0], partyWith(matchState({ myGuess: MY_GUESS })));
    expect(guessButton()).toHaveTextContent('Waiting for the others…');
    expect(guess).toHaveBeenCalledOnce();
  });

  it('a reaction during a guess is sent at once too, and leaves the pin locked', async () => {
    const { guess, react } = await play(matchState());
    placePin();
    press('match-guess');
    press('reaction-wow');

    expect(react.mock.calls).toEqual([['l1', 'wow']]);
    expect(guess).toHaveBeenCalledOnce();
    expect(guessButton()).toHaveAttribute('aria-busy', 'true');
    expect(guessMap()).toHaveAttribute('aria-disabled', 'true');
  });

  it('each says how it failed in its own place', async () => {
    const { guess, guesses, reacts } = await play(matchState());
    placePin();
    press('match-guess');
    press('reaction-wow');
    await refuse(guesses[0], new GameError('server_unavailable'));
    await refuse(reacts[0], new GameError('rate_limited'));

    const reactionBar = within(screen.getByRole('group', { name: 'Reactions' }));
    expect(screen.getByRole('alert')).toHaveTextContent(UNREACHABLE);
    expect(reactionBar.getByText('Slow down a moment.')).toBeInTheDocument();
    expect(reactionBar.queryByText(UNREACHABLE, { exact: false })).not.toBeInTheDocument();
    expect(guessButton()).not.toHaveAttribute('aria-busy');

    press('match-guess');
    expect(guess).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(reactionBar.getByText('Slow down a moment.')).toBeInTheDocument();
  });

  it('a report of a dead street waits for the guess, and is sent though that fails', async () => {
    const { guess, reportBad, guesses } = await play(matchState());
    placePin();
    press('match-guess');
    act(() => views.pano!.onError?.(new PanoError('not_found')));
    expect(guess).toHaveBeenCalledOnce();
    expect(reportBad).not.toHaveBeenCalled();

    await refuse(guesses[0], new GameError('server_unavailable'));
    expect(reportBad).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert')).toHaveTextContent(UNREACHABLE);
  });

  it('a guess that waits behind a report is not sent for the street that replaces it', async () => {
    const { guess, reportBad, reports } = await play(matchState({ target: { panoId: 'bad-1' } }));
    expect(reportBad).toHaveBeenCalledOnce();
    placePin();
    press('match-guess');

    await answer(reports[0], partyWith(matchState({ target: { panoId: 'good-1' } })));
    expect(guess).not.toHaveBeenCalled();
    expect(guessButton()).not.toHaveAttribute('aria-busy');
    expect(screen.queryByTestId('guess-pin')).not.toBeInTheDocument();
  });

  it('a reaction that is refused once the match has moved on is refused out loud', async () => {
    const { guesses, reacts } = await play(matchState());
    placePin();
    press('match-guess');
    press('reaction-ouch');
    await answer(guesses[0], partyWith(resultsState()));
    await refuse(reacts[0], new GameError('rate_limited'));
    expect(screen.getByText('Slow down a moment.')).toBeInTheDocument();
  });
});

describe('MatchScreen: through a match and the next', () => {
  it('announces each phase', () => {
    const { update } = show(matchState({ roundNo: 2 }));
    const region = screen.getByTestId('match-status');
    expect(region).toHaveAttribute('role', 'status');
    expect(announced()).toBe('Round 2. 90 seconds.');

    update(resultsState({ roundNo: 2 }));
    expect(announced()).toBe('Results: you scored 4,200 points, second of four.');
    update(overState());
    expect(announced()).toBe('Match over. Kererū won');
    expect(screen.getByTestId('match-status')).toBe(region);
  });

  it('the panorama, guess map and result map mount once across two rounds and a rematch', () => {
    const { update } = show(matchState());
    expect(views.mounts).toEqual({ pano: 1, guess: 1, result: 0 });

    update(resultsState());
    expect(views.mounts).toEqual({ pano: 1, guess: 1, result: 1 });
    expect(screen.getByTestId('mock-pano').closest('[inert]')).not.toBeNull();
    update(matchState({ roundNo: 2 }));
    expect(shownPano()).toEqual({ panoId: 'm1-pano2' });
    expect(screen.getByTestId('mock-result-map').closest('[inert]')).not.toBeNull();
    update(resultsState({ roundNo: 2 }));
    update(overState());
    update(null);
    update(matchState({ matchId: 'm2' }));
    expect(shownPano()).toEqual({ panoId: 'm2-pano1' });
    update(resultsState({ matchId: 'm2' }));

    expect(views.mounts).toEqual({ pano: 1, guess: 1, result: 1 });
  });

  it('is out of the way while the lobby is showing', () => {
    const { guess, update } = show(matchState());
    placePin();
    update(null);

    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByTestId('match-screen')).toHaveAttribute('inert');
    // Space is the lobby's again, to scroll the page with.
    expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(true);
    expect(guess).not.toHaveBeenCalled();
  });

  it('waits for a match that has not come yet', () => {
    show(null, { lobby: { status: 'in_match' } }, { hidden: false });
    expect(screen.getByTestId('match-screen')).toBeVisible();
    expect(views.mounts).toEqual({ pano: 0, guess: 0, result: 0 });
  });
});

describe('MatchScreen: what a mode adds', () => {
  it('shows its status while playing and its note above the results', () => {
    modePanels.classic = {
      Status: ({ match, me }: ModeProps) => <p>Status {`${match.roundNo} ${me}`}</p>,
      RoundNote: ({ match, me }: ModeProps) => <p>Note {`${match.roundNo} ${me}`}</p>,
    };
    const { update } = show(matchState());
    expect(screen.getByText('Status 1 p1')).toBeInTheDocument();
    expect(screen.queryByText(/^Note/)).not.toBeInTheDocument();

    update(resultsState());
    expect(within(screen.getByTestId('match-results')).getByText('Note 1 p1')).toBeInTheDocument();
    expect(screen.queryByText(/^Status/)).not.toBeInTheDocument();
  });
});
