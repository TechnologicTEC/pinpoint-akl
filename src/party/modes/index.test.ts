import { describe, expect, it } from 'vitest';
import { DuelRoundNote, DuelStatus } from './DuelPanel';
import { modePanels } from './index';
import { StandingRoundNote, StandingStatus } from './StandingPanel';
import { SurvivalRoundNote, SurvivalStatus } from './SurvivalPanel';

describe('modePanels', () => {
  it('has panels for every mode but Live Classic', () => {
    const duel = { Status: DuelStatus, RoundNote: DuelRoundNote };
    expect(modePanels).toEqual({
      duel,
      team_duel: duel,
      last_standing: { Status: StandingStatus, RoundNote: StandingRoundNote },
      survival: { Status: SurvivalStatus, RoundNote: SurvivalRoundNote },
    });
  });
});
