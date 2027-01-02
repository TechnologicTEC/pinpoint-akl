// The words of a live match.
import { divisionAt, DIVISIONS } from '../../features/ranked/divisions';
import { formatPoints } from '../../game/text';
import { formatScore } from '../../lib/format';
import type {
  MatchPlayer,
  MatchState,
  RankedResult,
  ReactionKind,
  RoundGuess,
} from '../../lib/partyTypes';
import { isSpared, livesText, lossText } from './lives';

export const WAITING = 'Waiting for the others…';
export const WATCHING = 'You’re watching this round.';
export const OUT_WATCHING = 'You’re out. Watching the rest.';
export const NO_STREET = 'Street View has nothing to show here.';
export const NO_STREET_GUESS = `${NO_STREET} Pin your best guess.`;
export const MAPS_DOWN = 'Google Maps couldn’t load. Check your connection, then reload the page.';

const VOID = 'No result. Street View wasn’t available, so nobody’s rating changed.';

export const DOWN_LOSS =
  'Street View wasn’t available for you. The first two times in 24 hours, the match is called off. ' +
  'After that, it counts as a loss.';

export const REACTIONS: [ReactionKind, string][] = [
  ['wave', 'Wave'],
  ['gg', 'GG'],
  ['wow', 'Wow'],
  ['ha', 'Ha'],
  ['hmm', 'Hmm'],
  ['ouch', 'Ouch'],
];
export const REACTION_LABELS = Object.fromEntries(REACTIONS) as Record<ReactionKind, string>;

// As many as a lobby holds.
const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];

const nameList = new Intl.ListFormat('en-NZ');

/** 'Round 2 of 5', or 'Round 7' in a mode that goes on until somebody wins. */
export function roundText({ roundNo, totalRounds }: MatchState): string {
  return totalRounds === null ? `Round ${roundNo}` : `Round ${roundNo} of ${totalRounds}`;
}

/** The letter that stands for a player on the map and on their badge. */
export function initialOf(nickname: string): string {
  return ([...nickname.trim()][0] ?? '?').toLocaleUpperCase('en-NZ');
}

export function findPlayer(match: MatchState, playerId: string): MatchPlayer | undefined {
  return match.players.find((player) => player.playerId === playerId);
}

type Ranking = RankedResult['players'][number];

/** A player's rating and what the match has done to it. None in a party's match. */
export function rankingOf(
  { ranked }: MatchState,
  playerId: string,
): Ranking | undefined {
  return ranked?.players.find((player) => player.playerId === playerId);
}

/** 'You’re up to Gold.' when the match has taken the player into another division. */
export function divisionNews({ rating, division, change }: Ranking): string | null {
  const rank = DIVISIONS.findIndex(({ slug }) => slug === division);
  const climbed = rank - DIVISIONS.indexOf(divisionAt(rating - (change ?? 0)));
  if (climbed === 0) return null;
  return `You’re ${climbed > 0 ? 'up' : 'down'} to ${DIVISIONS[rank].name}.`;
}

/**
 * Why the player has lost a ranked match that they are still looking at, though they are marked as
 * having left it. Whoever leaves goes from the page. Only a report that Street View is down, when it
 * voids the match no more, keeps them here.
 */
export function downLossText({ ranked, phase, players }: MatchState, me: string): string | null {
  if (!ranked || ranked.voided || phase !== 'over') return null;
  return players.some(({ playerId, left }) => playerId === me && left) ? DOWN_LOSS : null;
}

/** Two who end a ranked match level have both won it, as far as their places go. */
export function isRankedDraw({ ranked, winners }: MatchState): boolean {
  return !!ranked && winners !== null && winners.length > 1;
}

/** What leaving a match is called, what is asked first and the page it leads to. */
export function leavingOf({ ranked, status }: MatchState) {
  if (!ranked) return { label: 'Leave party', question: 'Leave this party?', to: '/party' };
  // Once the match is settled, in the results of its last round, leaving changes nothing.
  const question =
    status === 'active' ? 'Leave? This match will count as a loss.' : 'Leave this match?';
  return { label: 'Leave match', question, to: '/ranked' };
}

/** The player at the screen first, where a narrow strip always shows them. The others keep their order. */
export function mineFirst(players: MatchPlayer[], me: string): MatchPlayer[] {
  return players.toSorted((a, b) => Number(b.playerId === me) - Number(a.playerId === me));
}

/** Whether the player takes part in this round. Anyone else in the lobby watches. */
export function canGuess(match: MatchState, me: string): boolean {
  return match.iAmIn && findPlayer(match, me)?.eliminatedRound == null;
}

/**
 * Whether a first guess has brought the deadline of a duel forward. As it was dealt, a round ends
 * its time limit after a 3 s lead-in.
 */
export function isHurried({ mode, settings, startedAt, deadline }: MatchState): boolean {
  if (mode !== 'duel' && mode !== 'team_duel') return false;
  if (!startedAt || !deadline || settings.timeLimitS === null) return false;
  return Date.parse(deadline) < Date.parse(startedAt) + (3 + settings.timeLimitS) * 1000;
}

/** The round's guesses from best to worst. */
export function ranked(guesses: RoundGuess[]): RoundGuess[] {
  const distance = (guess: RoundGuess) => guess.distanceM ?? Number.MAX_VALUE;
  return guesses.toSorted((a, b) => b.score - a.score || distance(a) - distance(b));
}

/** Who the round put out, the player at the screen as 'You’re out.' */
function describeOut(match: MatchState, me: string): string[] {
  const out = match.result?.guesses.filter((guess) => guess.eliminated) ?? [];
  return out.map(({ playerId }) =>
    playerId === me ? 'You’re out.' : `${findPlayer(match, playerId)?.nickname} is out.`,
  );
}

function describeResults(match: MatchState, me: string): string {
  const { result } = match;
  if (!result) return '';
  const out = describeOut(match, me);
  const mine = result.guesses.find((guess) => guess.playerId === me);
  if (!mine) return [`Results of round ${result.roundNo}.`, ...out].join(' ');
  const better = result.guesses.filter((guess) => guess.score > mine.score).length;
  const place = `${ORDINALS[better]} of ${NUMBERS[result.guesses.length - 1]}`;
  const words = [`Results: you scored ${formatPoints(mine.score)}, ${place}.`];
  const lives = findPlayer(match, me)?.lives ?? null;
  if (lives !== null && !mine.eliminated) {
    const lost = mine.livesLost ?? 0;
    if (isSpared(match, mine)) words.push('You’re spared and keep your last life.');
    else if (lost > 0) words.push(`You lose ${lossText(lost)} and have ${livesText(lives)} left.`);
    else words.push(`You have ${livesText(lives)} left.`);
  }
  return [...words, ...out].join(' ');
}

/** How the match ended. */
export function finalHeadline(match: MatchState, me: string): string {
  const { status, players, winners, winningTeam } = match;
  if (match.ranked?.voided) return VOID;
  if (status === 'abandoned') return 'Nobody was guessing, so the match was called off.';
  if (winningTeam !== null)
    return winners?.includes(me) ? 'Your team won!' : `Team ${winningTeam} won`;
  if (isRankedDraw(match)) return 'It’s a draw';
  if (winners?.includes(me)) return 'You won!';
  const names = players
    .filter((player) => winners?.includes(player.playerId))
    .map((player) => player.nickname);
  return names.length > 0 ? `${nameList.format(names)} won` : 'The match is over';
}

/** What a ranked match did to the player's rating, for a screen reader. Nothing when it is void. */
function describeRating(match: MatchState, me: string): string[] {
  const mine = rankingOf(match, me);
  if (!mine || mine.change === null || match.ranked?.voided) return [];
  const { rating, change } = mine;
  const moved = `${change > 0 ? 'up' : 'down'} ${formatScore(Math.abs(change))}`;
  const words =
    change === 0
      ? `Your rating stays at ${formatScore(rating)}.`
      : `Your rating is ${formatScore(rating)}, ${moved}.`;
  return [words, divisionNews(mine) ?? []].flat();
}

function describeEnd(match: MatchState, me: string): string {
  const headline = finalHeadline(match, me);
  const rest = [downLossText(match, me) ?? [], ...describeRating(match, me)].flat();
  const stop = rest.length > 0 && !/[.!]$/.test(headline) ? '.' : '';
  return [`Match over. ${headline}${stop}`, ...rest].join(' ');
}

/** What a screen reader is told as the match moves on. */
export function describeMatch(match: MatchState, me: string): string {
  if (match.phase === 'results') return describeResults(match, me);
  if (match.phase === 'over') return describeEnd(match, me);
  if (match.myGuess) return WAITING;
  const start = `Round ${match.roundNo}. ${match.settings.timeLimitS} seconds.`;
  return canGuess(match, me) ? start : `${start} ${WATCHING}`;
}
