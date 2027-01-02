// The words and the rules of community maps, as their makers and players see them. The server checks
// the same rules: what is checked here is only to say sooner, and better, what is wrong.
import { formatScore } from '../../lib/format';
import { GameError, type MapPlace } from '../../lib/types';
import { actionErrorText } from '../party/modeText';

export const MIN_PLACES = 5; // that work, for a map to be published
export const MAX_PLACES = 500;
export const PLACE_GAP_M = 30;
export const NAME_LENGTH = { min: 3, max: 40 };
export const DESCRIPTION_LENGTH = 140;

export type MapText = { name: string; description: string };
export type TextProblem = { field: keyof MapText; text: string };

/** A text as it is sent: on one line, singly spaced and with the apostrophes the server takes. */
export function tidyText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const lengthOf = (text: string) => [...text].length;

/** What is wrong with a name and description that are ready to send, if it can be seen from here. */
export function findTextProblem({ name, description }: MapText): TextProblem | null {
  if (lengthOf(name) < NAME_LENGTH.min) {
    return { field: 'name', text: `A name needs at least ${NAME_LENGTH.min} characters.` };
  }
  if (lengthOf(name) > NAME_LENGTH.max) {
    return { field: 'name', text: `A name can have at most ${NAME_LENGTH.max} characters.` };
  }
  if (!/^[\p{L}\p{M}\p{N}'&,.! -]+$/u.test(name)) {
    return { field: 'name', text: "A name can have letters, numbers, spaces and ' - & , . ! only." };
  }
  if (lengthOf(description) > DESCRIPTION_LENGTH) {
    return {
      field: 'description',
      text: `A description can have at most ${DESCRIPTION_LENGTH} characters.`,
    };
  }
  if (description.includes('://')) {
    return { field: 'description', text: 'A description can’t have a web address in it.' };
  }
  return null;
}

/**
 * For a text that the server refuses though nothing is wrong with it here, as when a word in it is
 * blocked. The server does not say which of the two it is about. `saved` is what it last took.
 */
export function refusedTextProblem(sent: MapText, saved: MapText | null): TextProblem {
  const nameChanged = sent.name !== saved?.name;
  const descriptionChanged = sent.description !== (saved?.description ?? '');
  if (!descriptionChanged) {
    return { field: 'name', text: 'That name can’t be used. Try another one.' };
  }
  if (!nameChanged) {
    return { field: 'description', text: 'That description can’t be used. Try other words.' };
  }
  return {
    field: 'name',
    text: 'The name or the description has something in it that can’t be used. Try other words.',
  };
}

const counted = (n: number, one: string, many: string) => `${formatScore(n)} ${n === 1 ? one : many}`;

export const placeCount = (n: number) => counted(n, 'place', 'places');
export const likeCount = (n: number) => counted(n, 'like', 'likes');
export const playedBy = (n: number) =>
  n === 0 ? 'Not played yet' : `Played by ${counted(n, 'player', 'players')}`;

/** Where a place is. Those on the water's edge and the far roads are in no suburb. */
export const suburbOf = (place: Pick<MapPlace, 'suburbName'>) =>
  place.suburbName ?? 'Outside the suburbs';

/** Why a map with these places cannot be published, or null when it can. */
export function publishBlocker(places: MapPlace[]): string | null {
  const missing = MIN_PLACES - places.filter((place) => !place.stale).length;
  if (missing <= 0) return null;
  return `A map needs five working places before it can be published: ${missing} more to go.`;
}

/** The link that opens the picker with a map chosen, on whichever copy of the site this is. */
export function mapLink(slug: string): string {
  return `${window.location.href.split('#')[0]}#/play?map=${slug}`;
}

/** What to tell the player when the server would not do something with a map. */
export function mapErrorText(error: unknown): string {
  return actionErrorText(error instanceof GameError ? error.code : 'unexpected');
}
