import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import type { LobbyInfo, PartyApi, PartyState } from '../../lib/partyTypes';
import type { GameApi, MapInfo } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { PartyProvider } from '../../party/context';
import { useLobby } from '../../party/useLobby';
import { fakeApi, fakeOnline, fakeParty, TEST_MAPS } from '../../test/helpers';
import { communityMap, PLAYER } from '../maps/testMaps';
import { LobbySettings } from './LobbySettings';
import { MODE_NAMES, MODE_RULES } from './modeText';
import { partyState } from './testState';

// All Auckland, City Centre and Central Isthmus are on the server. The rest are not.
const MAPS: MapInfo[] = TEST_MAPS.map((map, i) => ({ ...map, online: i < 3 }));

function renderSettings({
  lobby = {},
  isHost = true,
  listMaps = () => Promise.resolve(MAPS),
  online = null,
}: {
  lobby?: Partial<LobbyInfo>;
  isHost?: boolean;
  listMaps?: GameApi['listMaps'];
  online?: OnlineApi | null;
} = {}) {
  const onChange = vi.fn();
  render(
    <ApiProvider api={fakeApi({ listMaps })}>
      <OnlineProvider api={online}>
        <h1>Party</h1>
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
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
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

describe('LobbySettings, with community maps', () => {
  const mine = communityMap({ slug: 'mine2222', name: 'Bays & Beaches', isMine: true });
  const draft = communityMap({ slug: 'draft222', name: 'Half done', published: false, online: false });
  const theirs = communityMap({ slug: 'theirs22', name: 'Volcano loop', locationCount: 7 });
  const NOTE = 'This map has 7 places, so a match on it ends after 7 rounds at most.';
  const withMaps = (overrides: Partial<OnlineApi> = {}) =>
    fakeOnline({ getProfile: async () => PLAYER, myMaps: async () => [mine, draft], ...overrides });

  it('lists the host’s published maps after the official ones', async () => {
    const { onChange, user } = renderSettings({ online: withMaps() });

    const group = await screen.findByRole('group', { name: 'Your maps' });
    await screen.findByRole('option', { name: 'City Centre' });
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Bays & Beaches',
    ]);
    expect(options('Map')).toEqual([
      'All Auckland',
      'City Centre',
      'Central Isthmus',
      'Bays & Beaches',
    ]);
    await user.selectOptions(select('Map'), 'mine2222');
    expect(onChange).toHaveBeenCalledWith('classic', 'mine2222', SETTINGS);
  });

  it('always names the party’s own map, and says how many rounds a small one gives', async () => {
    renderSettings({ online: withMaps(), lobby: { map: theirs } });
    await screen.findByRole('option', { name: 'Bays & Beaches' });

    expect(select('Map')).toHaveDisplayValue('Volcano loop');
    expect(select('Map')).toHaveAccessibleDescription(NOTE);
  });

  it('tells everyone else about a small map too, and says nothing of one with 30 places', () => {
    renderSettings({ isHost: false, lobby: { map: theirs } });
    expect(screen.getByText(NOTE)).toBeInTheDocument();

    renderSettings({ isHost: false, lobby: { map: { ...theirs, locationCount: 30 } } });
    expect(screen.getAllByText(/ends after/)).toHaveLength(1);
  });

  it('says when the host’s own maps don’t load, and keeps the official ones', async () => {
    renderSettings({ online: withMaps({ myMaps: () => Promise.reject(new Error('no')) }) });

    expect(await screen.findByText('Your own maps didn’t load.')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'City Centre' })).toBeInTheDocument();
  });

  it('asks a server from before community maps for none', async () => {
    const myMaps = vi.fn<OnlineApi['myMaps']>();
    const getProfile = async () => ({ nickname: 'Tūī' }) as Profile;
    renderSettings({ online: withMaps({ getProfile, myMaps }) });
    await screen.findByRole('option', { name: 'City Centre' });

    expect(myMaps).not.toHaveBeenCalled();
  });

  it('keeps a setting changed while the last one is saved, and sends it next', async () => {
    const state = partyState();
    const answers: ((value: PartyState) => void)[] = [];
    const updateLobby = vi.fn<PartyApi['updateLobby']>(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    function Lobby() {
      const { view, busy, actions } = useLobby('ABC234');
      if (view.status !== 'ready') return null;
      return (
        <LobbySettings lobby={view.state.lobby} isHost busy={busy} onChange={actions.update} />
      );
    }
    render(
      <ApiProvider api={fakeApi({ listMaps: () => Promise.resolve(MAPS) })}>
        <OnlineProvider api={null}>
          <PartyProvider api={fakeParty({ joinLobby: async () => state, updateLobby })}>
            <Lobby />
          </PartyProvider>
        </OnlineProvider>
      </ApiProvider>,
    );
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByRole('combobox', { name: 'Rounds' }), '3');
    await user.selectOptions(select('Round time'), '2 min');
    expect(updateLobby).toHaveBeenCalledTimes(1);

    const saved = { ...SETTINGS, rounds: 3 };
    const answer = partyState({ lobby: { settings: saved, version: 2 } });
    await act(async () => answers[0](answer));

    expect(updateLobby).toHaveBeenCalledTimes(2);
    expect(updateLobby).toHaveBeenLastCalledWith('l1', 'classic', 'auckland', {
      ...saved,
      timeLimitS: 120,
    });
    expect(select('Round time')).toHaveValue('120');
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
