import type { ComponentType } from 'react';
import type { MatchState, PartyMode } from '../../lib/partyTypes';

/** `me` is the id of the player at the screen, who may only be watching. */
export type ModeProps = { match: MatchState; me: string };

/** What a mode adds to the match screen: `Status` while playing, `RoundNote` above the results. */
export const modePanels: Partial<
  Record<PartyMode, { Status: ComponentType<ModeProps>; RoundNote: ComponentType<ModeProps> }>
> = {};
