import { useEffect, useRef, useState } from 'react';
import { actionErrorText, MODE_NAMES } from '../features/party/modeText';
import { GuessPanel } from '../game/GuessPanel';
import { LoadingCover } from '../game/LoadingCover';
import { useGameKeys } from '../game/useGameKeys';
import { useStreetView } from '../game/useStreetView';
import type { MatchState, PartyState } from '../lib/partyTypes';
import { PanoError, type GameErrorCode, type LatLng, type ResultMapProps } from '../lib/types';
import { ResultMap } from '../map';
import { PanoView } from '../pano';
import { Alert, cx, focusHeading } from '../ui';
import { FinalStandings } from './match/FinalStandings';
import { MatchHud } from './match/MatchHud';
import {
  canGuess,
  describeMatch,
  findPlayer,
  initialOf,
  NO_STREET,
  NO_STREET_GUESS,
  WAITING,
  WATCHING,
} from './match/matchText';
import { indexOfPlayer, mapColourFor } from './match/playerColours';
import { ReactionBar } from './match/ReactionBar';
import { RoundResults } from './match/RoundResults';
import { Scoreboard } from './match/Scoreboard';
import { modePanels } from './modes';
import type { LobbyView, useLobby } from './useLobby';

type MatchScreenProps = {
  state: PartyState;
  /** From this device's clock to the server's. */
  offsetMs: number;
  /** Who has the lobby open. */
  onlineIds: string[];
  reactions: Extract<LobbyView, { status: 'ready' }>['reactions'];
  busy: boolean;
  actionError: GameErrorCode | null;
  actions: Pick<
    ReturnType<typeof useLobby>['actions'],
    'guess' | 'reportBad' | 'rematch' | 'react' | 'leave'
  >;
  /** The lobby is showing. The panorama and the maps wait here for the next match. */
  hidden?: boolean;
};

/** What the screen asks of the server. */
type Request = 'guess' | 'report' | 'rematch' | 'react';

/** One location in one round: it changes when the round does, and when a dead street is replaced. */
function streetKey(match: MatchState | null): string | null {
  if (match?.phase !== 'guessing' || !match.target) return null;
  return [match.matchId, match.roundNo, match.target.panoId].join();
}

/** What the panorama goes by. It must stay the same object while the street does. */
function streetOf(match: MatchState) {
  return {
    roundNo: match.roundNo,
    totalRounds: match.totalRounds ?? match.roundNo,
    target: match.target!,
    heading: match.heading ?? 0,
    startedAt: match.startedAt ?? '',
    deadline: null, // the match's clock keeps the time
    totalScore: 0,
  };
}

/** Every pin of the round around the one answer. */
function pinsToShow(match: MatchState): ResultMapProps['rounds'] {
  const { result } = match;
  if (!result) return [];
  return result.guesses.map(({ playerId, guess }) => ({
    actual: result.actual,
    guess,
    // With no pin the label would sit on the answer.
    label: guess ? initialOf(findPlayer(match, playerId)?.nickname ?? '') : undefined,
    color: mapColourFor(indexOfPlayer(match, playerId)),
  }));
}

/**
 * The lobby does one thing at a time and ignores what is asked meanwhile. This asks once it is
 * free, unless the street has changed by then.
 */
function useWhenFree(busy: boolean, street: string | null) {
  const waiting = useRef<{ street: string | null; ask: () => void } | null>(null);
  useEffect(() => {
    const next = waiting.current;
    if (busy || !next) return;
    waiting.current = null;
    if (next.street === street) next.ask();
  }, [busy, street]);

  return (ask: () => void) => {
    if (busy) waiting.current = { street, ask };
    else ask();
  };
}

/** The keys of a solo game, for as long as this is mounted. */
function GuessKeys(props: Parameters<typeof useGameKeys>[0]) {
  useGameKeys(props);
  return null;
}

/**
 * A live match, from its first street to the final standings.
 *
 * As on the solo game's screen there is one panorama, one guess map and one result map, since
 * Google bills each that is created. Each mounts when there is first something to show in it, and
 * from then on is only hidden: between rounds, and in the lobby between matches.
 */
export function MatchScreen(props: MatchScreenProps) {
  const { state, offsetMs, onlineIds, reactions, busy, actionError, actions } = props;
  const { hidden = false } = props;
  const { lobby, members, match } = state;
  const me = members.find((member) => member.isMe)?.playerId ?? '';
  const host = members.find((member) => member.isHost);
  const phase = match?.phase;
  const guessing = phase === 'guessing' ? match : null;
  const reviewing = phase === 'results' || phase === 'over';
  const playing = guessing !== null && canGuess(guessing, me);

  // The match the views were last set up for, which they keep while the lobby is showing.
  const [lastMatch, setLastMatch] = useState(match);
  if (match && match !== lastMatch) setLastMatch(match);
  const setting = match ?? lastMatch;

  // Every snapshot is made of new objects, so what belongs to a street goes by its key.
  const key = streetKey(match);
  const [street, setStreet] = useState<{ key: string; round: ReturnType<typeof streetOf> }>();
  if (match && key !== null && key !== street?.key) setStreet({ key, round: streetOf(match) });

  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [pin, setPin] = useState<{ key: string | null; at: LatLng } | null>(null);
  // What was last asked of the server and in which phase, to tell whose an error is.
  const [asked, setAsked] = useState<{ what: Request; in: string }>();
  const phaseKey = match ? [match.matchId, match.roundNo, match.phase].join() : '';
  const reported = useRef(new Set<string>());
  const whenFree = useWhenFree(busy, key);

  function ask(what: Request, call: () => void) {
    setAsked({ what, in: phaseKey });
    call();
  }
  const isLatest = (what: Request) =>
    asked?.what === what && asked.in === phaseKey;
  const errorOf = (what: Request) =>
    actionError && isLatest(what) ? actionErrorText(actionError) : null;

  const view = useStreetView(key !== null && key === street?.key ? street.round : null, {
    onReady: () => setReadyKey(key),
    onError: (error) => {
      setFailedKey(key);
      const notFound = error instanceof PanoError && error.kind === 'not_found';
      if (key === null || !notFound || !playing || reported.current.has(key)) return;
      reported.current.add(key);
      ask('report', () => whenFree(actions.reportBad));
    },
  });

  const noStreet = key !== null && failedKey === key;
  const noStreetText = playing ? NO_STREET_GUESS : NO_STREET;
  const looking = guessing !== null && !noStreet;
  const movement = setting?.settings.movement;
  const returnToStart = looking && movement === 'move' ? view.returnToStart : undefined;
  const faceNorth = looking && movement !== 'nmpz' ? view.faceNorth : undefined;

  const guessed = guessing?.myGuess ?? null;
  const placed = guessed ?? (key !== null && pin?.key === key ? pin.at : null);
  // Once a guess has been needed the map is there for good.
  const [hasGuessMap, setHasGuessMap] = useState(false);
  if (playing && !hasGuessMap) setHasGuessMap(true);
  const [hasResultMap, setHasResultMap] = useState(false);
  if (reviewing && !hasResultMap) setHasResultMap(true);

  function submit() {
    if (!placed || guessed) return;
    ask('guess', () => whenFree(() => actions.guess(placed)));
  }

  const roundRef = useRef<HTMLHeadingElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const guessRef = useRef<HTMLButtonElement>(null);
  const reactionsRef = useRef<HTMLDivElement>(null);

  // The focus follows the match, to a heading: it moves on by itself, and a key meant for the last
  // phase must not press something in the next. The reaction bar is there in every phase.
  useEffect(() => {
    if (hidden) return focusHeading();
    if (reactionsRef.current?.contains(document.activeElement)) return;
    (phase === 'guessing' ? roundRef : headingRef).current?.focus({ preventScroll: true });
  }, [hidden, phaseKey, phase]);

  const nameOf = (playerId: string) =>
    members.find((member) => member.playerId === playerId)?.nickname ??
    (match && findPlayer(match, playerId)?.nickname) ??
    'A player';

  const panel = match ? modePanels[match.mode] : undefined;
  const guessError = errorOf('guess');

  return (
    <main
      data-testid="match-screen"
      aria-hidden={hidden || undefined}
      inert={hidden}
      className={cx(
        'isolate h-dvh overflow-hidden bg-page',
        // It keeps its size, and so do the views in it, without lengthening the lobby's page.
        hidden ? 'invisible fixed inset-x-0 top-0 -z-10' : 'relative',
      )}
    >
      {!hidden && (
        <>
          <h1 className="sr-only">
            {MODE_NAMES[match?.mode ?? lobby.mode]}, {(match ?? lobby).map.name}
          </h1>
          <p role="status" data-testid="match-status" className="sr-only">
            {match && (noStreet && !guessed ? noStreetText : describeMatch(match, me))}
          </p>
        </>
      )}

      {setting && view.round && (
        <div
          aria-hidden={!looking || undefined}
          inert={!looking}
          // Isolated, so that nothing Google draws can rise above the signs and panels.
          className={cx('absolute inset-0 isolate', !looking && 'invisible')}
        >
          <PanoView
            target={view.round.target}
            heading={view.round.heading}
            movement={setting.settings.movement}
            resetSignal={view.resetSignal}
            northSignal={view.northSignal}
            onReady={view.onReady}
            onError={view.onError}
            onHeadingChange={view.onHeadingChange}
          />
        </div>
      )}
      <LoadingCover shown={!hidden && (!match || (looking && readyKey !== key))} />
      {noStreet && (
        // The status element says it to a screen reader.
        <p
          aria-hidden="true"
          data-testid="match-no-street"
          className="absolute inset-0 mx-auto grid max-w-sm place-items-center px-6 text-center text-lg font-bold"
        >
          {noStreetText}
        </p>
      )}

      {guessing && (
        <MatchHud
          match={guessing}
          offsetMs={offsetMs}
          heading={view.heading}
          roundRef={roundRef}
          onFaceNorth={faceNorth}
          onReturnToStart={returnToStart}
        >
          {panel && <panel.Status match={guessing} me={me} />}
          <Scoreboard match={guessing} me={me} onlineIds={onlineIds} />
          {!playing && (
            <p className="rounded-control bg-tide-700 px-4 py-1.5 font-bold text-sand-50">
              {WATCHING}
            </p>
          )}
          {guessError && (
            <div className="rounded-control bg-page">
              <Alert>{guessError}</Alert>
            </div>
          )}
        </MatchHud>
      )}

      {setting && hasResultMap && (
        <div
          aria-hidden={!reviewing || undefined}
          inert={!reviewing}
          className={cx(
            // On a phone the reactions have the row between the map and the words.
            'absolute inset-0 isolate grid grid-rows-[28dvh_4rem_minmax(0,1fr)] bg-page md:grid-cols-[minmax(20rem,27rem)_minmax(0,1fr)] md:grid-rows-1',
            !reviewing && 'invisible opacity-0',
          )}
        >
          <div className="overflow-y-auto max-md:row-start-3">
            {match?.phase === 'results' && (
              <RoundResults
                match={match}
                me={me}
                offsetMs={offsetMs}
                headingRef={headingRef}
                note={panel && <panel.RoundNote match={match} me={me} />}
              />
            )}
            {match?.phase === 'over' && (
              <FinalStandings
                match={match}
                me={me}
                isHost={lobby.hostId === me}
                hostName={host?.nickname ?? 'the host'}
                returning={busy && isLatest('rematch')}
                error={errorOf('rematch')}
                headingRef={headingRef}
                onRematch={() => ask('rematch', () => whenFree(actions.rematch))}
                onLeave={actions.leave}
              />
            )}
          </div>
          <div className="relative max-md:row-start-1">
            <ResultMap bounds={setting.map.bounds} rounds={match ? pinsToShow(match) : []} />
          </div>
        </div>
      )}

      {match && (
        <div
          className={cx(
            'absolute',
            reviewing
              ? 'inset-x-3 top-[calc(28dvh+0.375rem)] md:top-auto md:right-auto md:bottom-8 md:left-[28rem]'
              : 'inset-x-3 bottom-25 md:right-auto md:bottom-8 md:left-4',
          )}
        >
          <ReactionBar
            ref={reactionsRef}
            reactions={reactions}
            nameOf={nameOf}
            note={errorOf('react')}
            onReact={(kind) => ask('react', () => actions.react(kind))}
          />
        </div>
      )}

      {/* After the reactions, so that the map covers them when it grows. */}
      {setting && hasGuessMap && (
        <GuessPanel
          bounds={setting.map.bounds}
          guess={placed}
          submitting={busy && isLatest('guess')}
          waitingFor={guessed ? WAITING : undefined}
          hidden={!playing}
          buttonTestId="match-guess"
          buttonRef={guessRef}
          onGuessChange={(at) => setPin({ key, at })}
          onSubmit={submit}
        />
      )}
      {playing && (
        <GuessKeys
          mainButton={() => guessRef.current}
          returnToStart={returnToStart}
          faceNorth={faceNorth}
        />
      )}
    </main>
  );
}
