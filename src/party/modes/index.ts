import type { ComponentType } from 'react';
import type { MatchState, PartyMode } from '../../lib/partyTypes';
import { DuelRoundNote, DuelStatus } from './DuelPanel';
import { StandingRoundNote, StandingStatus } from './StandingPanel';
import { SurvivalRoundNote, SurvivalStatus } from './SurvivalPanel';

/** `me` is the id of the player at the screen, who may only be watching. */
export type ModeProps = { match: MatchState; me: string };

const duel = { Status: DuelStatus, RoundNote: DuelRoundNote };

/** What a mode adds to the match screen: `Status` while playing, `RoundNote` above the results. */
export const modePanels: Partial<
  Record<PartyMode, { Status: ComponentType<ModeProps>; RoundNote: ComponentType<ModeProps> }>
> = {
  duel,
  team_duel: duel,
  last_standing: { Status: StandingStatus, RoundNote: StandingRoundNote },
  survival: { Status: SurvivalStatus, RoundNote: SurvivalRoundNote },
};
