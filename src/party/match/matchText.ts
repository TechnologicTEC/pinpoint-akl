// The words of a live match.
import { formatPoints } from '../../game/text';
import type { MatchPlayer, MatchState, ReactionKind, RoundGuess } from '../../lib/partyTypes';
import { isSpared, livesText, lossText } from './lives';

export const WAITING = 'Waiting for the others…';
export const WATCHING = 'You’re watching this round.';
export const NO_STREET = 'Street View has nothing to show here.';
export const NO_STREET_GUESS = `${NO_STREET} Pin your best guess.`;
export const MAPS_DOWN = 'Google Maps couldn’t load. Check your connection, then reload the page.';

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
  if (status === 'abandoned') return 'Nobody was guessing, so the match was called off.';
  if (winningTeam !== null)
    return winners?.includes(me) ? 'Your team won!' : `Team ${winningTeam} won`;
  if (winners?.includes(me)) return 'You won!';
  const names = players
    .filter((player) => winners?.includes(player.playerId))
    .map((player) => player.nickname);
  return names.length > 0 ? `${nameList.format(names)} won` : 'The match is over';
}

/** What a screen reader is told as the match moves on. */
export function describeMatch(match: MatchState, me: string): string {
  if (match.phase === 'results') return describeResults(match, me);
  if (match.phase === 'over') return `Match over. ${finalHeadline(match, me)}`;
  if (match.myGuess) return WAITING;
  const start = `Round ${match.roundNo}. ${match.settings.timeLimitS} seconds.`;
  return canGuess(match, me) ? start : `${start} ${WATCHING}`;
}
