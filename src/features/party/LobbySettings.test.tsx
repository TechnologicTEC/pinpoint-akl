import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { LobbyInfo } from '../../lib/partyTypes';
import type { GameApi, MapInfo } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { fakeApi, TEST_MAPS } from '../../test/helpers';
import { LobbySettings } from './LobbySettings';
import { MODE_NAMES, MODE_RULES } from './modeText';
import { partyState } from './testState';

// All Auckland, City Centre and Central Isthmus are on the server. The rest are not.
const MAPS: MapInfo[] = TEST_MAPS.map((map, i) => ({ ...map, online: i < 3 }));

function renderSettings({
  lobby = {},
  isHost = true,
  listMaps = () => Promise.resolve(MAPS),
}: {
  lobby?: Partial<LobbyInfo>;
  isHost?: boolean;
  listMaps?: GameApi['listMaps'];
} = {}) {
  const onChange = vi.fn();
  render(
    <ApiProvider api={fakeApi({ listMaps })}>
      <OnlineProvider api={null}>
        <LobbySettings
          lobby={partyState({ lobby }).lobby}
          isHost={isHost}
          busy={false}
          onChange={onChange}
        />
      </OnlineProvider>
    </ApiProvider>,
  );
  return { onChange, user: userEvent.setup() };
}

const select = (name: string) => screen.getByRole('combobox', { name });
const options = (name: string) =>
  within(select(name))
    .getAllByRole('option')
    .map((option) => option.textContent);

const SETTINGS = { movement: 'move', timeLimitS: 90, rounds: 5 } as const;

describe('LobbySettings, for the host', () => {
  it('offers the five modes, with the rules of the chosen one', () => {
    renderSettings();

    expect(options('Mode')).toEqual(Object.values(MODE_NAMES));
    expect(select('Mode')).toHaveValue('classic');
    expect(select('Mode')).toHaveAccessibleDescription(MODE_RULES.classic);
  });

  it.each([
    ['duel', 60],
    ['team_duel', 60],
    ['last_standing', 60],
    ['survival', 60],
  ])('starts %s with its own round time', async (mode, timeLimitS) => {
    const { onChange, user } = renderSettings();

    await user.selectOptions(select('Mode'), mode);

    expect(onChange).toHaveBeenCalledWith(mode, 'auckland', { ...SETTINGS, timeLimitS });
  });

  it('offers only the maps that are online', async () => {
    const { onChange, user } = renderSettings();
    await screen.findByRole('option', { name: 'City Centre' });

    expect(options('Map')).toEqual(['All Auckland', 'City Centre', 'Central Isthmus']);
    await user.selectOptions(select('Map'), 'central');

    expect(onChange).toHaveBeenCalledWith('classic', 'central', SETTINGS);
  });

  it('names the map of the lobby while the others load, and asks again if they do not', async () => {
    const listMaps = vi
      .fn<GameApi['listMaps']>()
      .mockRejectedValueOnce(new Error('no'))
      .mockResolvedValue(MAPS);
    const { user } = renderSettings({ listMaps });
    expect(options('Map')).toEqual(['All Auckland']);

    expect(await screen.findByRole('alert')).toHaveTextContent('The maps didn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('option', { name: 'City Centre' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('changes the movement', async () => {
    const { onChange, user } = renderSettings();
    const group = within(screen.getByRole('group', { name: 'Movement' }));
    expect(group.getByRole('button', { name: 'Moving' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(group.getByRole('button', { name: 'Fixed view' }));

    expect(onChange).toHaveBeenCalledWith('classic', 'auckland', {
      ...SETTINGS,
      movement: 'nmpz',
    });
  });

  it('offers round times from 10 s to 10 min, and no way to turn the clock off', async () => {
    const { onChange, user } = renderSettings();

    expect(options('Round time')[0]).toBe('10 s');
    expect(options('Round time').at(-1)).toBe('10 min');
    expect(options('Round time')).not.toContain('Off');
    await user.selectOptions(select('Round time'), '2 min');

    expect(onChange).toHaveBeenCalledWith('classic', 'auckland', { ...SETTINGS, timeLimitS: 120 });
  });

  it('shows a round time that is not one of its own', () => {
    renderSettings({ lobby: { settings: { ...SETTINGS, timeLimitS: 75 } } });

    expect(select('Round time')).toHaveValue('75');
    expect(options('Round time')).toContain('75 s');
  });

  it('offers 1 to 10 rounds for Live Classic', async () => {
    const { onChange, user } = renderSettings();

    expect(options('Rounds')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    await user.selectOptions(select('Rounds'), '3');

    expect(onChange).toHaveBeenCalledWith('classic', 'auckland', { ...SETTINGS, rounds: 3 });
  });

  it('offers no rounds for the other modes', () => {
    renderSettings({ lobby: { mode: 'duel' } });

    expect(screen.queryByRole('combobox', { name: 'Rounds' })).not.toBeInTheDocument();
  });

  it('keeps showing what was chosen while the server is asked, then what the server says', async () => {
    const sent = vi.fn();
    /** As useLobby does: busy from the press until the answer. */
    function Asking() {
      const [busy, setBusy] = useState(false);
      return (
        <>
          <LobbySettings
            lobby={partyState().lobby}
            isHost
            busy={busy}
            onChange={(...change) => {
              sent(...change);
              setBusy(true);
            }}
          />
          <button onClick={() => setBusy(false)}>refused</button>
        </>
      );
    }
    render(
      <ApiProvider api={fakeApi({ listMaps: () => Promise.resolve(MAPS) })}>
        <OnlineProvider api={null}>
          <Asking />
        </OnlineProvider>
      </ApiProvider>,
    );
    const user = userEvent.setup();

    await user.selectOptions(select('Rounds'), '3');
    expect(select('Rounds')).toHaveValue('3');

    // A second choice while the first is on its way builds on it. The lobby sends it after the first.
    await user.selectOptions(select('Round time'), '2 min');
    expect(select('Round time')).toHaveValue('120');
    expect(select('Rounds')).toHaveValue('3');
    expect(sent).toHaveBeenLastCalledWith('classic', 'auckland', {
      ...SETTINGS,
      rounds: 3,
      timeLimitS: 120,
    });

    await user.click(screen.getByRole('button', { name: 'refused' }));
    expect(select('Rounds')).toHaveValue('5');
  });
});

describe('LobbySettings, for everyone else', () => {
  it('shows the same settings, with nothing to change', () => {
    renderSettings({ isHost: false });

    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    const values = screen.getAllByRole('definition').map((value) => value.textContent);
    expect(terms).toEqual(['Mode', 'Map', 'Movement', 'Round time', 'Rounds']);
    expect(values).toEqual(['Live Classic', 'All Auckland', 'Moving', '90 s', '5']);
    expect(screen.getByText(MODE_RULES.classic)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('leaves the rounds out for the other modes', () => {
    renderSettings({ isHost: false, lobby: { mode: 'survival' } });

    expect(screen.getAllByRole('term').map((term) => term.textContent)).not.toContain('Rounds');
  });
});
