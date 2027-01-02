import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/context';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import type { GameErrorCode } from '../../lib/types';
import { OnlineProvider } from '../../online/OnlineProvider';
import { deferred, fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';
import { LobbyView } from './LobbyView';
import { AS_GUEST, AS_HOST, member, partyState } from './testState';

type Props = Parameters<typeof LobbyView>[0];

const fakeActions = () => ({
  setReady: vi.fn(),
  setTeam: vi.fn(),
  update: vi.fn(),
  start: vi.fn(),
  claimHost: vi.fn(),
  leave: vi.fn(() => Promise.resolve()),
});

function renderLobby(overrides: Partial<Props> = {}, online: OnlineApi | null = null) {
  const actions = fakeActions();
  let props: Props = {
    state: partyState(),
    onlineIds: ['p1', 'p2'],
    connected: true,
    channelFailed: false,
    unreachable: false,
    busy: false,
    actionError: null,
    actions,
    ...overrides,
  };
  // The page is held in state, so that the lobby can be given something new to show.
  let put: (next: Props) => void = () => {};
  function Page() {
    const [shown, setShown] = useState(props);
    put = setShown;
    return <LobbyView {...shown} />;
  }
  const router = createMemoryRouter(
    [
      { path: '/party/:code', element: <Page /> },
      { path: '/party', element: <h1>Start or join</h1> },
    ],
    { initialEntries: ['/party/ABC234'] },
  );
  render(
    <ApiProvider api={fakeApi({ listMaps: () => Promise.resolve(TEST_MAPS) })}>
      <OnlineProvider api={online}>
        <RouterProvider router={router} />
      </OnlineProvider>
    </ApiProvider>,
  );
  /** As a new snapshot from the server would. */
  const show = (changes: Partial<Props>) => {
    props = { ...props, ...changes };
    act(() => put(props));
  };
  return { actions, router, show, user: userEvent.setup() };
}

const inviteLink = () => `${window.location.href.split('#')[0]}#/party/ABC234`;

describe('LobbyView: the invitation', () => {
  it('shows the code, and the invite link in a read-only field', () => {
    renderLobby();

    expect(screen.getByText('ABC234')).toBeInTheDocument();
    const field = screen.getByLabelText('Invite link');
    expect(field).toHaveValue(inviteLink());
    expect(field).toHaveAttribute('readonly');
  });

  it('copies the invite link', async () => {
    const { user } = renderLobby();

    await user.click(screen.getByRole('button', { name: 'Copy invite link' }));

    expect(await navigator.clipboard.readText()).toBe(inviteLink());
    expect(screen.getByText('Link copied.')).toHaveAttribute('role', 'status');
  });

  it('selects the link when the browser refuses the clipboard', async () => {
    const { user } = renderLobby();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));

    await user.click(screen.getByRole('button', { name: 'Copy invite link' }));

    expect(screen.getByLabelText('Invite link')).toHaveFocus();
    expect(screen.getByText('The link is selected. Copy it from the box.')).toBeInTheDocument();
  });
});

describe('LobbyView: getting ready', () => {
  it.each([
    [true, 'true', false],
    [false, 'false', true],
  ])('has a Ready toggle (ready: %s)', async (ready, pressed, next) => {
    const members = [{ ...AS_HOST[0], ready }, AS_HOST[1]];
    const { actions, user } = renderLobby({ state: partyState({ members }) });
    const toggle = screen.getByTestId('lobby-ready');
    expect(toggle).toHaveAccessibleName('Ready');
    expect(toggle).toHaveAttribute('aria-pressed', pressed);

    await user.click(toggle);

    expect(actions.setReady).toHaveBeenCalledWith(next);
  });

  it.each([
    [1, 'host', '1 player isn’t ready yet. You can start anyway.'],
    [2, 'host', '2 players aren’t ready yet. You can start anyway.'],
    [1, 'guest', '1 player isn’t ready yet.'],
  ])('notes that %i are not ready, to the %s, without blocking Start', (count, who, note) => {
    const members = (who === 'host' ? AS_HOST : AS_GUEST).map((m, i) => ({
      ...m,
      ready: i >= count,
    }));
    renderLobby({ state: partyState({ members }) });

    expect(screen.getByText(note)).toBeInTheDocument();
    if (who === 'host') expect(screen.getByTestId('lobby-start')).toBeEnabled();
  });

  it('has no such note when everyone is ready', () => {
    renderLobby();

    expect(screen.queryByText(/ready yet/)).not.toBeInTheDocument();
  });

  it('passes a change of team on', async () => {
    const members = AS_HOST.map((m, i) => ({ ...m, team: i === 0 ? (1 as const) : (2 as const) }));
    const { actions, user } = renderLobby({
      state: partyState({ lobby: { mode: 'team_duel' }, members }),
    });

    await user.click(screen.getByRole('button', { name: 'Switch to team 2' }));

    expect(actions.setTeam).toHaveBeenCalledWith(2);
  });
});

describe('LobbyView: starting', () => {
  it('gives the host the settings and Start', async () => {
    const { actions, user } = renderLobby();

    expect(screen.getByRole('combobox', { name: 'Mode' })).toBeInTheDocument();
    const start = screen.getByTestId('lobby-start');
    expect(start).toBeEnabled();
    expect(screen.queryByText(/Waiting for/)).not.toBeInTheDocument();

    await user.click(start);

    expect(actions.start).toHaveBeenCalledOnce();
  });

  it('passes a change of settings on', async () => {
    const { actions, user } = renderLobby();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Rounds' }), '7');

    expect(actions.update).toHaveBeenCalledWith('classic', 'auckland', {
      movement: 'move',
      timeLimitS: 90,
      rounds: 7,
    });
  });

  it.each([
    ['duel', [...AS_HOST, member(3)], 'Duel needs exactly 2 players.'],
    ['last_standing', AS_HOST, 'Last One Standing needs at least 3 players.'],
    ['team_duel', AS_HOST.map((m) => ({ ...m, team: 1 as const })), 'Each team needs a player.'],
  ] as const)('says why %s cannot start', (mode, members, reason) => {
    renderLobby({ state: partyState({ lobby: { mode }, members: [...members] }) });

    const start = screen.getByTestId('lobby-start');
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(reason);
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it('shows everyone else the settings read-only, and who they wait for', () => {
    renderLobby({ state: partyState({ members: AS_GUEST }) });

    expect(screen.getByText('Waiting for Tūī to start')).toBeInTheDocument();
    expect(screen.queryByTestId('lobby-start')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByText('Live Classic')).toBeInTheDocument();
    expect(screen.getByText('All Auckland')).toBeInTheDocument();
  });
});

describe('LobbyView: Start while the match is being made', () => {
  it('is busy and keeps the focus, and is ready again if that fails', async () => {
    const { actions, show, user } = renderLobby();
    const start = screen.getByTestId('lobby-start');
    // As the hook does, which is busy from the press.
    actions.start.mockImplementation(() => show({ busy: true }));

    await user.click(start);

    expect(start).toHaveAttribute('aria-busy', 'true');
    expect(start).toHaveFocus();
    expect(start).toBeEnabled();
    await user.click(start);
    expect(actions.start).toHaveBeenCalledOnce();

    show({ busy: false, actionError: 'no_locations' });
    expect(start).not.toHaveAttribute('aria-busy');
    expect(start).toHaveFocus();
  });

  it('is not busy while something else is', async () => {
    const { show, user } = renderLobby();

    show({ busy: true });

    const start = screen.getByTestId('lobby-start');
    expect(start).not.toHaveAttribute('aria-busy');
    // A press now is ignored, so it must not look as if a match is being made.
    await user.click(start);
    expect(start).not.toHaveAttribute('aria-busy');
  });

  it('says that a press would be ignored while something else is under way', () => {
    const { show } = renderLobby();
    const start = screen.getByTestId('lobby-start');
    expect(start).not.toHaveAttribute('aria-disabled');

    show({ busy: true });
    expect(start).toHaveAttribute('aria-disabled', 'true');
    expect(start).toBeEnabled(); // it keeps the focus if it has it

    show({ busy: false });
    expect(start).not.toHaveAttribute('aria-disabled');
  });
});

describe('LobbyView: inviting friends', () => {
  const online = () =>
    fakeOnline({
      getProfile: async () => ({ id: 'p1', nickname: 'Tūī', friends: 1 }) as Profile,
      getFriends: async () => ({
        friends: [{ playerId: 'p9', nickname: 'Weka', level: 3, rating: 1000, division: 'silver' }],
        incoming: [],
        outgoing: [],
      }),
    });

  it.each([
    ['the host', AS_HOST],
    ['a guest', AS_GUEST],
  ])('offers it to %s', async (_, members) => {
    renderLobby({ state: partyState({ members }) }, online());

    expect(await screen.findByTestId('invite-friend')).toHaveAccessibleName('Invite Weka');
  });

  it('shows nothing of it in a ranked lobby', async () => {
    const api = online();
    const getFriends = vi.spyOn(api, 'getFriends');
    renderLobby({ state: partyState({ lobby: { ranked: true } }) }, api);
    await act(async () => {});

    expect(screen.queryByText('Invite friends')).not.toBeInTheDocument();
    expect(getFriends).not.toHaveBeenCalled();
  });
});

describe('LobbyView: a host who is away', () => {
  it('says so to the others, and lets one of them take over', async () => {
    const state = partyState({ lobby: { hostAway: true }, members: AS_GUEST });
    const { actions, user } = renderLobby({ state });

    expect(screen.getByText('Tūī is away.')).toHaveAttribute('role', 'status');
    expect(screen.queryByText(/Waiting for/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Take over as host' }));

    expect(actions.claimHost).toHaveBeenCalledOnce();
  });

  it('offers nothing of the kind while the host is there, or to the host', () => {
    const { show } = renderLobby({ state: partyState({ members: AS_GUEST }) });
    expect(screen.queryByTestId('claim-host')).not.toBeInTheDocument();

    show({ state: partyState({ lobby: { hostAway: true } }) });
    expect(screen.queryByTestId('claim-host')).not.toBeInTheDocument();
    expect(screen.queryByText(/is away/)).not.toBeInTheDocument();
  });
});

describe('LobbyView: leaving and trouble', () => {
  it('leaves, then returns to the party page', async () => {
    const left = deferred<void>();
    const actions = { ...fakeActions(), leave: vi.fn(() => left.promise) };
    const { router, user } = renderLobby({ actions });
    const leave = screen.getByTestId('lobby-leave');
    expect(leave).toHaveAccessibleName('Leave party');

    await user.click(leave);

    expect(actions.leave).toHaveBeenCalledOnce();
    expect(leave).toHaveAttribute('aria-busy', 'true');
    expect(router.state.location.pathname).toBe('/party/ABC234');

    await act(async () => left.resolve());

    await waitFor(() => expect(router.state.location.pathname).toBe('/party'));
  });

  it('says that it is reconnecting when the channel is lost, and keeps the lobby', async () => {
    const { show } = renderLobby({ connected: false });
    // Not yet connected is not the same as lost.
    expect(screen.queryByText('Reconnecting…')).not.toBeInTheDocument();

    show({ connected: true });
    show({ connected: false });

    expect(screen.getByText('Reconnecting…')).toHaveAttribute('role', 'status');
    expect(screen.getAllByTestId('lobby-player')).toHaveLength(2);
    expect(screen.getByTestId('lobby-start')).toBeEnabled();

    show({ connected: true });
    expect(screen.queryByText('Reconnecting…')).not.toBeInTheDocument();
  });

  it('says when live updates do not get through, which is not the server being lost', () => {
    const { show } = renderLobby({ connected: false, onlineIds: [] });
    show({ channelFailed: true });

    const note = /^Live updates aren’t getting through/;
    expect(screen.getByText(note)).toHaveAttribute('role', 'status');
    expect(screen.queryByText('away')).not.toBeInTheDocument();

    show({ unreachable: true });
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    expect(screen.getByText('The game server can’t be reached. Trying again…')).toBeInTheDocument();
  });

  it.each<[GameErrorCode, string]>([
    ['not_host', 'Only the host can do that.'],
    ['match_running', 'A match is already running.'],
    ['rate_limited', 'Slow down a moment.'],
    ['not_enough_players', 'There aren’t enough players for this mode.'],
  ])('puts %s in an alert in plain words', (actionError, text) => {
    renderLobby({ actionError });

    expect(screen.getByRole('alert')).toHaveTextContent(text);
  });

  it('has no alert when nothing went wrong', () => {
    renderLobby();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
