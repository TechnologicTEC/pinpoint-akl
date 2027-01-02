import type { Ref } from 'react';
import { useNavigate } from 'react-router';
import { WaitingForHost } from '../../features/party/WaitingForHost';
import { Roadside } from '../../game/Roadside';
import { Sign } from '../../game/Sign';
import { formatPoints } from '../../game/text';
import { formatScore } from '../../lib/format';
import type { MatchPlayer, MatchState } from '../../lib/partyTypes';
import { Alert, Button } from '../../ui';
import { LeaveButton } from '../LeaveButton';
import { livesText } from './lives';
import { downLossText, finalHeadline, isRankedDraw } from './matchText';
import { RankedResult } from './RankedResult';
import { PlayerBadge } from './Scoreboard';

type FinalStandingsProps = {
  match: MatchState;
  me: string;
  isHost: boolean;
  hostName: string;
  /** The server has not heard from the host for a while. */
  hostAway: boolean;
  /** The player has asked to take over as host and it is on its way. */
  claiming: boolean;
  /** The host has asked for the lobby and it is on its way. */
  returning: boolean;
  /** Why going back to the lobby or taking over did not work. */
  error: string | null;
  headingRef: Ref<HTMLHeadingElement>;
  onRematch: () => void;
  onClaimHost: () => void;
  onLeave: () => Promise<void>;
};

const placeOf = ({ place }: MatchPlayer) => place ?? Number.MAX_VALUE;

/** What a player's place goes by in the match's mode. */
function standingOf({ mode, teams }: MatchState, player: MatchPlayer): string {
  const { left, eliminatedRound, team, health, lives, totalScore } = player;
  if (mode === 'classic') return formatScore(totalScore);
  if (eliminatedRound !== null) return `Out in round ${eliminatedRound}`;
  if (left) return 'Left';
  if (mode === 'last_standing') return 'Still in';
  if (mode === 'survival') return livesText(lives ?? 0);
  const healthLeft = mode === 'team_duel' ? teams?.find((side) => side.team === team)?.health : health;
  return `${formatScore(healthLeft ?? 0)} health`;
}

/** What else there is to say of a player: their team, and the points where those do not decide. */
function detailsOf({ mode }: MatchState, { left, team, totalScore }: MatchPlayer): string {
  const details = mode === 'classic' ? (left ? ['Left'] : []) : [formatPoints(totalScore)];
  return [...(team === null ? [] : [`Team ${team}`]), ...details].join(' · ');
}

/** How the match ended, and the way on from it. */
export function FinalStandings(props: FinalStandingsProps) {
  const { match, me, isHost, hostName, hostAway, claiming, returning, error, headingRef } = props;
  const { onRematch, onClaimHost, onLeave } = props;
  const { players, winners, xpGained, ranked } = match;
  const downLoss = downLossText(match, me);
  const navigate = useNavigate();

  return (
    <Roadside
      aria-label="Final standings"
      heading={
        <h2 ref={headingRef} tabIndex={-1} className="break-words shadow-none outline-none md:text-3xl">
          {finalHeadline(match, me)}
        </h2>
      }
      sign={
        <Sign className="px-3 py-1 md:px-4">
          <ol role="list" data-testid="match-final" className="divide-y-2 divide-sand-50/25">
            {players
              .toSorted((a, b) => placeOf(a) - placeOf(b))
              .map((player) => {
                const { playerId, nickname, place } = player;
                const details = detailsOf(match, player);
                return (
                  <li
                    key={playerId}
                    className="flex items-center gap-3 py-2 text-lg leading-tight font-extrabold tabular-nums"
                  >
                    {place !== null && <span className="w-6 text-right">{place}</span>}
                    <PlayerBadge match={match} playerId={playerId} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words">
                        {nickname} {playerId === me && <span className="font-bold">(you)</span>}
                      </p>
                      {details && <p className="text-base font-normal">{details}</p>}
                      {winners?.includes(playerId) && !isRankedDraw(match) && (
                        <p className="mt-1 w-fit rounded-md bg-sand-50 px-2 pt-0.5 text-base text-harbour-950">
                          Winner
                        </p>
                      )}
                    </div>
                    <span className="max-w-24 shrink-0 text-right">{standingOf(match, player)}</span>
                  </li>
                );
              })}
          </ol>
        </Sign>
      }
    >
      <div className="mb-3 flex flex-wrap items-start gap-x-4 gap-y-1 font-bold tabular-nums empty:hidden md:text-xl">
        <RankedResult match={match} me={me} />
        {xpGained !== null && !ranked?.voided && <p>+{formatScore(xpGained)} XP</p>}
      </div>
      {downLoss && <p className="mb-3">{downLoss}</p>}
      {error && <Alert className="mb-3">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        {ranked ? (
          <Button
            data-testid="ranked-again"
            // Joining the queue leaves the lobby of a match that is over.
            onClick={() => void navigate('/ranked', { state: { find: true } })}
          >
            Find another match
          </Button>
        ) : isHost ? (
          <Button data-testid="match-rematch" busy={returning} onClick={onRematch}>
            Back to lobby
          </Button>
        ) : (
          <WaitingForHost
            hostName={hostName}
            hostAway={hostAway}
            claiming={claiming}
            onClaim={onClaimHost}
          >
            {`Waiting for ${hostName}…`}
          </WaitingForHost>
        )}
        {ranked ? (
          <LeaveButton leave={onLeave} to="/ranked" label="Leave" />
        ) : (
          <LeaveButton leave={onLeave} />
        )}
      </div>
    </Roadside>
  );
}
