import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { GameHandle, ResultMapProps, RoundInfo } from '../lib/types';
import { ResultMap } from '../map';
import { PanoView } from '../pano';
import { cx } from '../ui';
import { ElsewhereNotice, GameErrorNotice } from './GameErrorNotice';
import { GuessPanel } from './GuessPanel';
import { Hud } from './Hud';
import { LoadingCover } from './LoadingCover';
import { RoundResult } from './RoundResult';
import type { SoloState } from './soloMachine';
import { Summary } from './Summary';
import { ANSWERED_ELSEWHERE, describeFinalScore, describeResult, FINDING_STREET } from './text';
import { useGameKeys } from './useGameKeys';
import { useSoloGame } from './useSoloGame';
import { useStreetView } from './useStreetView';

const NO_ROUNDS: ResultMapProps['rounds'] = [];

function gameIn(state: SoloState): GameHandle | null {
  if (state.phase === 'summary') return state.summary;
  return state.phase === 'loading' || state.phase === 'error' ? null : state.game;
}

function roundsToShow(state: SoloState): ResultMapProps['rounds'] {
  if (state.phase === 'result') return [state.result];
  if (state.phase !== 'summary') return NO_ROUNDS;
  return state.summary.rounds.map(({ roundNo, actual, guess }) => ({
    actual,
    guess,
    label: String(roundNo),
  }));
}

/** What a screen reader is told as the game moves on. */
function announcementFor(state: SoloState, timedOut: boolean): string | null {
  // The wait is announced with its round, not in the loading phase before it. The status element
  // is new then, and only a change to one that is already there is read out.
  if (state.phase === 'guessing') return state.panoReady ? null : FINDING_STREET;
  if (state.phase === 'result') return describeResult(state.result, timedOut);
  if (state.phase === 'elsewhere') return ANSWERED_ELSEWHERE;
  return state.phase === 'summary' ? describeFinalScore(state.summary) : null;
}

/**
 * A solo game, from the first street to the final score.
 *
 * Google bills each panorama and each map that is created, so the screen has one panorama, one
 * guess map and one result map. Each mounts when there is first something to show in it, and
 * from then on it is only hidden, never unmounted: not between rounds, not in the summary and not
 * when Play again changes the game in the address.
 */
export function GameScreen() {
  const { gameId = '' } = useParams();
  const navigate = useNavigate();
  const { state, moveGuess, submit, timeUp, next, panoReady, panoFailed } = useSoloGame(gameId);
  const guessing = state.phase === 'guessing' ? state : null;
  const reviewing = state.phase === 'result' || state.phase === 'summary';

  const street = useStreetView(guessing?.round ?? null, {
    onReady: panoReady,
    onError: panoFailed,
  });

  // The game the views were last set up for, which they keep while the next one loads.
  const currentGame = gameIn(state);
  const [lastGame, setLastGame] = useState(currentGame);
  if (currentGame && currentGame !== lastGame) setLastGame(currentGame);
  const game = currentGame ?? lastGame;

  const movement = game?.settings.movement;
  const returnToStart = guessing && movement === 'move' ? street.returnToStart : undefined;
  const faceNorth = guessing && movement !== 'nmpz' ? street.faceNorth : undefined;

  // When the clock runs out the guess is made with whatever has been placed.
  const [expiredRound, setExpiredRound] = useState<RoundInfo | null>(null);
  const expire = useEffectEvent(() => {
    setExpiredRound(guessing?.round ?? null);
    timeUp();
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
  const onwardRef = useRef<HTMLButtonElement>(null); // next round, continue or play again
  const homeRef = useRef<HTMLAnchorElement>(null);

  useGameKeys({
    mainButton: () => (guessing ? guessRef : onwardRef).current,
    returnToStart,
    faceNorth,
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
      <h1 className="sr-only">{game ? `Solo game, ${game.map.name}` : 'Solo game'}</h1>
      <p role="status" className="sr-only">
        {announcementFor(state, timedOut)}
      </p>

      {game && street.round && (
        <div
          aria-hidden={!guessing || undefined}
          inert={!guessing}
          // Isolated, so that nothing Google draws can rise above the signs and panels.
          className={cx('absolute inset-0 isolate', !guessing && 'invisible')}
        >
          <PanoView
            target={street.round.target}
            heading={street.round.heading}
            movement={game.settings.movement}
            resetSignal={street.resetSignal}
            northSignal={street.northSignal}
            onReady={street.onReady}
            onError={street.onError}
            onHeadingChange={street.onHeadingChange}
          />
        </div>
      )}
      <LoadingCover shown={phase === 'loading' || (guessing !== null && !guessing.panoReady)} />

      {guessing && (
        <Hud
          round={guessing.round}
          heading={street.heading}
          roundRef={roundRef}
          onFaceNorth={faceNorth}
          onReturnToStart={returnToStart}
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
            'absolute inset-0 grid grid-rows-[40dvh_minmax(0,1fr)] bg-page md:grid-cols-[minmax(20rem,27rem)_minmax(0,1fr)] md:grid-rows-1',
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
              <Summary summary={state.summary} playAgainRef={onwardRef} />
            )}
          </div>
          <div className="relative max-md:row-start-1">
            <ResultMap bounds={game.map.bounds} rounds={roundsToShow(state)} />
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
