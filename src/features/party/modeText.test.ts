import { describe, expect, it } from 'vitest';
import type { PartyMode } from '../../lib/partyTypes';
import { actionErrorText, MODE_NAMES, MODE_RULES, startBlocker } from './modeText';
import { member, partyState } from './testState';

/** A lobby of `count` players, in alternate teams for Team Duel. */
function lobbyOf(mode: PartyMode, count: number) {
  const members = Array.from({ length: count }, (_, i) =>
    member(i + 1, { team: mode === 'team_duel' ? (i % 2 === 0 ? 1 : 2) : null }),
  );
  return partyState({ lobby: { mode }, members });
}

describe('MODE_NAMES and MODE_RULES', () => {
  it('names the five modes', () => {
    expect(MODE_NAMES).toEqual({
      classic: 'Live Classic',
      duel: 'Duel',
      team_duel: 'Team Duel',
      last_standing: 'Last One Standing',
      survival: 'Suburb Survival',
    });
  });

  it.each(Object.keys(MODE_NAMES) as PartyMode[])(
    'gives the rules of %s in one or two sentences',
    (mode) => {
      const sentences = MODE_RULES[mode].split(/(?<=\.)\s+/);
      expect(sentences.length).toBeLessThanOrEqual(2);
      expect(MODE_RULES[mode]).toMatch(/\.$/);
    },
  );
});

describe('MODE_RULES', () => {
  it('tells of the countdown in both duels', () => {
    expect(MODE_RULES.duel).toContain('short countdown');
    expect(MODE_RULES.team_duel).toContain('short countdown');
  });

  it('tells that no pin costs a life in Suburb Survival', () => {
    expect(MODE_RULES.survival).toContain('or no pin at all, costs one');
  });
});

describe('startBlocker', () => {
  it.each<[PartyMode, number, string | null]>([
    ['classic', 1, 'Live Classic needs at least 2 players.'],
    ['classic', 2, null],
    ['classic', 10, null],
    ['classic', 11, 'Live Classic takes at most 10 players.'],
    ['duel', 1, 'Duel needs exactly 2 players.'],
    ['duel', 2, null],
    ['duel', 3, 'Duel needs exactly 2 players.'],
    ['team_duel', 1, 'Team Duel needs at least 2 players.'],
    ['team_duel', 2, null],
    ['team_duel', 6, null],
    ['team_duel', 7, 'Team Duel takes at most 6 players.'],
    ['last_standing', 2, 'Last One Standing needs at least 3 players.'],
    ['last_standing', 3, null],
    ['last_standing', 10, null],
    ['last_standing', 11, 'Last One Standing takes at most 10 players.'],
    ['survival', 2, 'Suburb Survival needs at least 3 players.'],
    ['survival', 3, null],
    ['survival', 10, null],
    ['survival', 11, 'Suburb Survival takes at most 10 players.'],
  ])('%s with %i players: %s', (mode, count, reason) => {
    expect(startBlocker(lobbyOf(mode, count))).toBe(reason);
  });

  it.each([1, 2] as const)('wants a player in each team, not everyone in team %i', (team) => {
    const members = [member(1, { team }), member(2, { team })];

    expect(startBlocker(partyState({ lobby: { mode: 'team_duel' }, members }))).toBe(
      'Each team needs a player.',
    );
  });
});

describe('actionErrorText', () => {
  it.each([
    ['not_host', 'Only the host can do that.'],
    ['match_running', 'A match is already running.'],
    ['no_locations', 'That map isn’t ready for online play yet.'],
    ['rate_limited', 'Slow down a moment.'],
    ['server_unavailable', 'The game server can’t be reached. Check your connection.'],
    ['not_enough_players', 'There aren’t enough players for this mode.'],
    ['too_many_players', 'There are too many players for this mode.'],
    ['bad_teams', 'Each team needs a player.'],
    ['lobby_full', 'That party is full.'],
    ['round_over', 'That didn’t work. Try again.'],
    ['unexpected', 'That didn’t work. Try again.'],
  ] as const)('puts %s in plain words', (code, text) => {
    expect(actionErrorText(code)).toBe(text);
  });
});
