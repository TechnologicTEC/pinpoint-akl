import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { actionErrorText, MODE_NAMES, SERVER_LOST } from '../features/party/modeText';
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
  MAPS_DOWN,
  NO_STREET,
  NO_STREET_GUESS,
  OUT_WATCHING,
  WAITING,
  WATCHING,
} from './match/matchText';
import { indexOfPlayer, mapColourFor } from './match/playerColours';
import { ReactionBar } from './match/ReactionBar';
import { RoundResults } from './match/RoundResults';
import { Scoreboard } from './match/Scoreboard';
import { useRequests, type RequestKind } from './match/useRequests';
import { modePanels } from './modes';
import { REPORT_AGAIN_MS, type LobbyView, type useLobby } from './useLobby';

type MatchScreenProps = {
  state: PartyState;
  /** From this device's clock to the server's. */
  offsetMs: number;
  /** Who has the lobby open. */
  onlineIds: string[];
  reactions: Extract<LobbyView, { status: 'ready' }>['reactions'];
  /** The server does not answer. What is on screen may be out of date. */
  unreachable: boolean;
  busy: boolean;
  actionError: GameErrorCode | null;
  /** Why the last reaction was not sent. */
  reactError: GameErrorCode | null;
  actions: Pick<
    ReturnType<typeof useLobby>['actions'],
    'guess' | 'reportBad' | 'reportDown' | 'rematch' | 'claimHost' | 'react' | 'leave'
  >;
  /** The lobby is showing. The panorama and the maps wait here for the next match. */
  hidden?: boolean;
};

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

/** In Suburb Survival the map draws the suburb the street was in. */
function areasToShow({ mode, result }: MatchState): ResultMapProps['areas'] {
  const suburb = mode === 'survival' ? result?.actualSuburb : null;
  return suburb ? [{ paths: suburb.paths }] : undefined;
}

/** The keys of a solo game, for as long as this is mounted. */
function GameKeys(props: Parameters<typeof useGameKeys>[0]) {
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
  const { state, offsetMs, onlineIds, reactions, unreachable, busy, actionError } = props;
  const { reactError, actions, hidden = false } = props;
  const { lobby, members, match } = state;
  const me = members.find((member) => member.isMe)?.playerId ?? '';
  const host = members.find((member) => member.isHost);
  const phase = match?.phase;
  const guessing = phase === 'guessing' ? match : null;
  const reviewing = phase === 'results' || phase === 'over';
  const playing = guessing !== null && canGuess(guessing, me);
  const isOut = match !== null && findPlayer(match, me)?.eliminatedRound != null;
  const isRanked = match ? !!match.ranked : lobby.ranked === true;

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
  // Google Maps fails for every street, and may say so only once. So it is remembered until it shows
  // a street or finds that there is none, whichever round it said so in.
  const [mapsDown, setMapsDown] = useState(false);
  const [pin, setPin] = useState<{ key: string | null; at: LatLng } | null>(null);
  const phaseKey = match ? [match.matchId, match.roundNo, match.phase].join() : '';
  // How often each dead street has been reported, and which match that Google Maps is down in.
  const reports = useRef(new Map<string, number>());
  const downIn = useRef<string | null>(null);
  const requests = useRequests({ busy, actionError, phase: phaseKey, street: key });
  const errorOf = (kind: RequestKind) => {
    const code = requests.errorOf(kind);
    return code && actionErrorText(code);
  };

  const view = useStreetView(key !== null && key === street?.key ? street.round : null, {
    onReady: () => {
      setReadyKey(key);
      setMapsDown(false);
    },
    onError: (error) => {
      const notFound = error instanceof PanoError && error.kind === 'not_found';
      setFailedKey(key);
      setMapsDown(!notFound);
      if (!notFound && match && isRanked && downIn.current !== match.matchId) {
        downIn.current = match.matchId;
        actions.reportDown();
      }
      if (key === null || !notFound || !playing || reports.current.has(key)) return;
      reports.current.set(key, 1);
      requests.ask('report', actions.reportBad);
    },
  });

  // A report that the connection lost is made once more.
  const reportLost = requests.errorOf('report') === 'server_unavailable';
  const reportAgain = useEffectEvent((street: string) => {
    if (reports.current.get(street) !== 1) return;
    reports.current.set(street, 2);
    requests.ask('report', actions.reportBad);
  });
  useEffect(() => {
    if (!reportLost || key === null) return;
    const timer = setTimeout(() => reportAgain(key), REPORT_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [reportLost, key]);

  const guessed = guessing?.myGuess ?? null;
  const noStreet = key !== null && (mapsDown || failedKey === key);
  const noStreetText = mapsDown ? MAPS_DOWN : playing && !guessed ? NO_STREET_GUESS : NO_STREET;
  const looking = guessing !== null && !noStreet;
  const movement = setting?.settings.movement;
  const canWalk = looking && movement === 'move';
  const returnToStart = canWalk ? view.returnToStart : undefined;
  const stepBack = canWalk ? view.stepBack : undefined;
  const toggleMark = canWalk ? view.toggleMark : undefined;
  const faceNorth = looking && movement !== 'nmpz' ? view.faceNorth : undefined;

  const placed = guessed ?? (key !== null && pin?.key === key ? pin.at : null);
  // Once a guess has been needed the map is there for good.
  const [hasGuessMap, setHasGuessMap] = useState(false);
  if (playing && !hasGuessMap) setHasGuessMap(true);
  const [hasResultMap, setHasResultMap] = useState(false);
  if (reviewing && !hasResultMap) setHasResultMap(true);

  function submit() {
    if (!placed || guessed) return;
    requests.ask('guess', () => actions.guess(placed));
  }

  // When the clock runs out the guess is made with the pin that has been placed, as in a solo game.
  // The server takes it for 2 s more.
  const deadline = playing && !guessed ? guessing.deadline : null;
  const timedOut = useRef<string | null>(null);
  const onTimeUp = useEffectEvent((ended: string) => {
    if (timedOut.current === ended) return;
    timedOut.current = ended;
    if (!requests.isUnderWay('guess')) submit();
  });
  useEffect(() => {
    if (deadline === null) return;
    const leftMs = Date.parse(deadline) - (Date.now() + offsetMs);
    const timer = setTimeout(() => onTimeUp(deadline), Math.max(0, leftMs));
    return () => clearTimeout(timer);
  }, [deadline, offsetMs]);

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
  const playError = unreachable ? SERVER_LOST : guessed ? null : errorOf('guess');

  return (
    <main
      data-testid="match-screen"
      aria-hidden={hidden || undefined}
      inert={hidden}
      className={cx(
        'isolate h-dvh overflow-hidden bg-page',
        // The result map's share of a phone. A low one needs the room for the results.
        '[--map-h:28dvh] [@media(max-height:44rem)]:[--map-h:20dvh]',
        // It keeps its size, and so do the views in it, without lengthening the lobby's page.
        hidden ? 'invisible fixed inset-x-0 top-0 -z-10' : 'relative',
      )}
    >
      {!hidden && (
        <>
          <h1 className="sr-only">
            {isRanked ? 'Ranked duel' : MODE_NAMES[match?.mode ?? lobby.mode]},{' '}
            {(match ?? lobby).map.name}
          </h1>
          <p role="status" data-testid="match-status" className="sr-only">
            {match &&
              (noStreet && (mapsDown || !guessed) ? noStreetText : describeMatch(match, me))}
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
            undoSignal={view.undoSignal}
            markSignal={view.markSignal}
            onReady={view.onReady}
            onError={view.onError}
            onHeadingChange={view.onHeadingChange}
            onTrailChange={view.onTrailChange}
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
          trail={view.trail}
          roundRef={roundRef}
          onFaceNorth={faceNorth}
          onReturnToStart={returnToStart}
          onStepBack={stepBack}
          onToggleMark={toggleMark}
          onLeave={actions.leave}
        >
          {panel && <panel.Status match={guessing} me={me} />}
          <Scoreboard match={guessing} me={me} onlineIds={onlineIds} />
          {!playing && (
            <p className="rounded-control bg-tide-700 px-4 py-1.5 font-bold text-sand-50">
              {isOut ? OUT_WATCHING : WATCHING}
            </p>
          )}
          {playError && (
            <div className="rounded-control bg-page">
              <Alert>{playError}</Alert>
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
            'absolute inset-0 isolate grid grid-rows-[var(--map-h)_4rem_minmax(0,1fr)] bg-page md:grid-cols-[minmax(20rem,27rem)_minmax(0,1fr)] md:grid-rows-1',
            !reviewing && 'invisible opacity-0',
          )}
        >
          {/* New in each phase, so that none starts where the last was scrolled to. */}
          <div key={phaseKey} className="overflow-y-auto max-md:row-start-3">
            {match?.phase === 'results' && (
              <RoundResults
                match={match}
                me={me}
                offsetMs={offsetMs}
                headingRef={headingRef}
                note={panel && <panel.RoundNote match={match} me={me} />}
                error={unreachable ? SERVER_LOST : null}
                onLeave={actions.leave}
              />
            )}
            {match?.phase === 'over' && (
              <FinalStandings
                match={match}
                me={me}
                isHost={lobby.hostId === me}
                hostName={host?.nickname ?? 'the host'}
                hostAway={lobby.hostAway}
                claiming={requests.isUnderWay('claim')}
                returning={requests.isUnderWay('rematch')}
                error={unreachable ? SERVER_LOST : (errorOf('rematch') ?? errorOf('claim'))}
                headingRef={headingRef}
                onRematch={() => requests.ask('rematch', actions.rematch)}
                onClaimHost={() => requests.ask('claim', actions.claimHost)}
                onLeave={actions.leave}
              />
            )}
          </div>
          <div className="relative max-md:row-start-1">
            <ResultMap
              bounds={setting.map.bounds}
              rounds={match ? pinsToShow(match) : []}
              areas={match ? areasToShow(match) : undefined}
            />
          </div>
        </div>
      )}

      {match && (
        <div
          className={cx(
            'absolute',
            reviewing
              ? 'inset-x-3 top-[calc(var(--map-h)+0.375rem)] md:top-auto md:right-auto md:bottom-8 md:left-[28rem]'
              : 'inset-x-3 bottom-25 md:right-auto md:bottom-8 md:left-4',
          )}
        >
          <ReactionBar
            ref={reactionsRef}
            reactions={reactions}
            nameOf={nameOf}
            note={reactError && actionErrorText(reactError)}
            onReact={actions.react}
          />
        </div>
      )}

      {/* After the reactions, so that the map covers them when it grows. */}
      {setting && hasGuessMap && (
        <GuessPanel
          bounds={setting.map.bounds}
          guess={placed}
          submitting={requests.isUnderWay('guess')}
          waitingFor={guessed ? WAITING : undefined}
          hidden={!playing}
          buttonTestId="match-guess"
          buttonRef={guessRef}
          onGuessChange={(at) => setPin({ key, at })}
          onSubmit={submit}
        />
      )}
      {guessing && (
        <GameKeys
          mainButton={() => (playing ? guessRef.current : null)}
          returnToStart={returnToStart}
          faceNorth={faceNorth}
          stepBack={stepBack}
          toggleMark={toggleMark}
        />
      )}
    </main>
  );
}
