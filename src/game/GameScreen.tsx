import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { StreakResult as StreakAnswer } from '../lib/onlineTypes';
import type { GameHandle, ResultMapProps, RoundInfo } from '../lib/types';
import { pageTitle } from '../lib/pageTitle';
import { ResultMap } from '../map';
import { useOnline } from '../online/OnlineProvider';
import { PanoView } from '../pano';
import { cx } from '../ui';
import { ElsewhereNotice, GameErrorNotice } from './GameErrorNotice';
import { GuessPanel } from './GuessPanel';
import { Hud } from './Hud';
import { LoadingCover } from './LoadingCover';
import { RoundResult } from './RoundResult';
import type { SoloState } from './soloMachine';
import type { StreakState } from './streak/streakMachine';
import { StreakResult } from './streak/StreakResult';
import { StreakSummary } from './streak/StreakSummary';
import { describeAnswer, describeEnding, NO_STREET } from './streak/streakText';
import { useStreakGame } from './streak/useStreakGame';
import { Summary } from './Summary';
import {
  ANSWERED_ELSEWHERE,
  describeFinalScore,
  describeResult,
  FINDING_STREET,
  gameName,
} from './text';
import { useGameKeys } from './useGameKeys';
import { useSoloGame } from './useSoloGame';
import { useStreetView } from './useStreetView';

const NO_ROUNDS: ResultMapProps['rounds'] = [];

/** A solo game or a Suburb Streak. What they have in common goes by the same phase. */
type PlayState = SoloState | StreakState;

function gameIn(state: PlayState): GameHandle | null {
  if (state.phase === 'summary') return state.summary;
  return state.phase === 'loading' || state.phase === 'error' ? null : state.game;
}

type Results = Pick<ResultMapProps, 'rounds' | 'areas'>;

/** An answer in a streak, with the outline of the suburb the place was in. */
function answerToShow(result: StreakAnswer): Results {
  return { rounds: [result], areas: [{ paths: result.actualSuburb.paths }] };
}

/** What the result map draws. A streak shows only its latest answer. */
function resultsToShow(state: PlayState): Results {
  switch (state.phase) {
    case 'result':
      return { rounds: [state.result] };
    case 'summary':
      return {
        rounds: state.summary.rounds.map(({ roundNo, actual, guess }) => ({
          actual,
          guess,
          label: String(roundNo),
        })),
      };
    case 'answered':
      return answerToShow(state.result);
    case 'ending':
      if (state.result) return answerToShow(state.result);
      // A summary has the places but not their suburbs.
      return { rounds: state.summary?.rounds.slice(-1) ?? NO_ROUNDS };
    default:
      return { rounds: NO_ROUNDS };
  }
}

/** What a screen reader is told as the game moves on. */
function announcementFor(state: PlayState, timedOut: boolean): string | null {
  switch (state.phase) {
    case 'guessing':
      // The wait is announced with its round, not in the loading phase before it. The status
      // element is new then, and only a change to one that is already there is read out.
      if (hasNoStreet(state)) return NO_STREET;
      return state.panoReady ? null : FINDING_STREET;
    case 'result':
      return describeResult(state.result, timedOut);
    case 'elsewhere':
      return ANSWERED_ELSEWHERE;
    case 'summary':
      return describeFinalScore(state.summary);
    case 'answered':
      return describeAnswer(state.result);
    case 'ending':
      return describeEnding(state.result, state.streak, state.summary?.newBadges);
    default:
      return null;
  }
}

/** Whether a streak has to be answered without a street to look at. */
function hasNoStreet(state: PlayState): boolean {
  return state.phase === 'guessing' && 'noStreet' in state && state.noStreet;
}

/**
 * A solo game or a Suburb Streak, from the first street to how it ended.
 *
 * Google bills each panorama and each map that is created, so the screen has one panorama, one
 * guess map and one result map. Each mounts when there is first something to show in it, and
 * from then on it is only hidden, never unmounted: not between rounds, not in the summary and not
 * when Play again changes the game in the address.
 */
export function GameScreen() {
  const { gameId = '' } = useParams();
  const navigate = useNavigate();
  const solo = useSoloGame(gameId);
  const streak = useStreakGame(gameId, solo.state);
  // A streak has no clock and is never left waiting for another tab, so those are solo's alone.
  const { moveGuess, submit, next, panoReady, panoFailed } = streak ?? solo;
  const state: PlayState = streak?.state ?? solo.state;
  const guessing = state.phase === 'guessing' ? state : null;
  const reviewing =
    state.phase === 'result' ||
    state.phase === 'summary' ||
    state.phase === 'answered' ||
    state.phase === 'ending';

  const street = useStreetView(guessing?.round ?? null, {
    onReady: panoReady,
    onError: panoFailed,
  });

  // The game the views were last set up for, which they keep while the next one loads.
  const currentGame = gameIn(state);
  const [lastGame, setLastGame] = useState(currentGame);
  if (currentGame && currentGame !== lastGame) setLastGame(currentGame);
  const game = currentGame ?? lastGame;

  const name = gameName(game);
  useEffect(() => {
    document.title = pageTitle(name);
  }, [name]);

  // Only the server gives a game a mode. Without a server there is nowhere else to save one.
  const hasServer = useOnline().status !== 'off';
  const browserOnly = hasServer && game !== null && game.mode === undefined;

  const noStreet = hasNoStreet(state);
  const looking = guessing !== null && !noStreet;
  const movement = game?.settings.movement;
  const canWalk = looking && movement === 'move';
  const returnToStart = canWalk ? street.returnToStart : undefined;
  const stepBack = canWalk ? street.stepBack : undefined;
  const toggleMark = canWalk ? street.toggleMark : undefined;
  const faceNorth = looking && movement !== 'nmpz' ? street.faceNorth : undefined;

  // When the clock runs out the guess is made with whatever has been placed.
  const [expiredRound, setExpiredRound] = useState<RoundInfo | null>(null);
  const expire = useEffectEvent(() => {
    setExpiredRound(guessing?.round ?? null);
    solo.timeUp();
  });
  const runningRound = guessing && !guessing.submitting ? guessing.round : null;
  useEffect(() => {
    if (!runningRound?.deadline) return;
    const left = Date.parse(runningRound.deadline) - Date.now();
    const timer = setTimeout(() => expire(), Math.max(0, left));
    return () => clearTimeout(timer);
  }, [runningRound]);
  const timedOut =
    state.phase === 'result' && (expiredRound === street.round || state.result.guess === null);

  const roundRef = useRef<HTMLHeadingElement>(null);
  const guessRef = useRef<HTMLButtonElement>(null);
  const onwardRef = useRef<HTMLButtonElement>(null); // next round, continue, play again or results
  const homeRef = useRef<HTMLAnchorElement>(null);

  useGameKeys({
    mainButton: () => (guessing ? guessRef : onwardRef).current,
    returnToStart,
    faceNorth,
    stepBack,
    toggleMark,
  });

  // The focus follows the game. A round begins with no pin, so its button cannot take the focus
  // yet and the round number does.
  const { phase } = state;
  useEffect(() => {
    const target = phase === 'guessing' ? roundRef : phase === 'error' ? homeRef : onwardRef;
    target.current?.focus({ preventScroll: true });
  }, [phase, street.round]);

  return (
    <main className="relative isolate h-dvh overflow-hidden bg-page">
      <h1 className="sr-only">
        {name}
        {game && `, ${game.map.name}`}
      </h1>
      <p role="status" className="sr-only">
        {announcementFor(state, timedOut)}
      </p>

      {game && street.round && (
        <div
          aria-hidden={!looking || undefined}
          inert={!looking}
          // Isolated, so that nothing Google draws can rise above the signs and panels.
          className={cx('absolute inset-0 isolate', !looking && 'invisible')}
        >
          <PanoView
            target={street.round.target}
            heading={street.round.heading}
            movement={game.settings.movement}
            resetSignal={street.resetSignal}
            northSignal={street.northSignal}
            undoSignal={street.undoSignal}
            markSignal={street.markSignal}
            onReady={street.onReady}
            onError={street.onError}
            onHeadingChange={street.onHeadingChange}
            onTrailChange={street.onTrailChange}
          />
        </div>
      )}
      <LoadingCover shown={phase === 'loading' || (looking && !guessing.panoReady)} />
      {noStreet && (
        // The status element says it to a screen reader.
        <p
          aria-hidden="true"
          className="absolute inset-0 mx-auto grid max-w-sm place-items-center px-6 text-center text-lg font-bold"
        >
          {NO_STREET}
        </p>
      )}

      {guessing && (
        <Hud
          round={guessing.round}
          heading={street.heading}
          trail={street.trail}
          // Every round before this one was answered right.
          streak={streak ? guessing.round.roundNo - 1 : undefined}
          browserOnly={browserOnly}
          roundRef={roundRef}
          onFaceNorth={faceNorth}
          onReturnToStart={returnToStart}
          onStepBack={stepBack}
          onToggleMark={toggleMark}
          onLeave={() => void navigate('/')}
        />
      )}
      {game && street.round && (
        <GuessPanel
          bounds={game.map.bounds}
          guess={guessing?.guess ?? null}
          submitting={guessing?.submitting ?? false}
          hidden={!guessing}
          buttonRef={guessRef}
          onGuessChange={moveGuess}
          onSubmit={submit}
        />
      )}

      {game && (
        <div
          aria-hidden={!reviewing || undefined}
          inert={!reviewing}
          className={cx(
            // A low phone needs most of its height for the words.
            '[--map-h:40dvh] [@media(max-height:44rem)]:[--map-h:28dvh]',
            'absolute inset-0 grid grid-rows-[var(--map-h)_minmax(0,1fr)] bg-page md:grid-cols-[minmax(20rem,27rem)_minmax(0,1fr)] md:grid-rows-1',
            !reviewing && 'invisible opacity-0',
          )}
        >
          <div className="overflow-y-auto max-md:row-start-2">
            {state.phase === 'result' && (
              <RoundResult
                result={state.result}
                totalRounds={game.settings.rounds}
                timedOut={timedOut}
                nextRef={onwardRef}
                onNext={next}
              />
            )}
            {state.phase === 'summary' && (
              <Summary
                summary={state.summary}
                browserOnly={browserOnly}
                playAgainRef={onwardRef}
              />
            )}
            {state.phase === 'answered' && (
              <StreakResult result={state.result} nextRef={onwardRef} onNext={next} />
            )}
            {state.phase === 'ending' && (
              <StreakSummary ending={state} playAgainRef={onwardRef} />
            )}
          </div>
          <div className="relative max-md:row-start-1">
            <ResultMap bounds={game.map.bounds} {...resultsToShow(state)} />
          </div>
        </div>
      )}

      {state.phase === 'elsewhere' && (
        <ElsewhereNotice continueRef={onwardRef} onContinue={next} />
      )}
      {state.phase === 'error' && <GameErrorNotice error={state} homeRef={homeRef} />}
    </main>
  );
}

export default GameScreen;
