import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Friends, OnlineApi } from '../../lib/onlineTypes';
import { GameError, type GameErrorCode } from '../../lib/types';
import { deferred } from '../../test/helpers';
import { AddFriend } from './AddFriend';

const NOBODY: Friends = { friends: [], incoming: [], outgoing: [] };
const FRIENDS: Friends = {
  ...NOBODY,
  friends: [{ playerId: 'p2', nickname: 'Kererū', level: 3, rating: 1000, division: 'silver' }],
};

function setup(friendRequest: OnlineApi['friendRequest'] = async () => NOBODY) {
  const api = { friendRequest: vi.fn(friendRequest) };
  const onSent = vi.fn();
  render(<AddFriend api={api} ownNickname="Tūī" onSent={onSent} />);
  const user = userEvent.setup();
  const add = async (name: string) => {
    await user.type(screen.getByTestId('friend-name'), name);
    await user.click(screen.getByTestId('friend-send'));
  };
  return { api, onSent, add, user };
}

describe('AddFriend', () => {
  it('asks by nickname, says so and clears the field', async () => {
    const { api, onSent, add } = setup();
    expect(screen.getByTestId('friend-name')).toHaveAccessibleName('Add a friend by nickname');

    await add('  Kererū ');

    expect(api.friendRequest).toHaveBeenCalledWith('Kererū');
    expect(onSent).toHaveBeenCalledWith(NOBODY);
    expect(screen.getByRole('status')).toHaveTextContent('Request sent to Kererū.');
    expect(screen.getByTestId('friend-name')).toHaveValue('');
  });

  it('says that you are friends when they had asked you already', async () => {
    const { add } = setup(async () => FRIENDS);

    await add('kererū');

    expect(screen.getByRole('status')).toHaveTextContent('You and Kererū are now friends.');
  });

  it.each<[GameErrorCode, string]>([
    ['unknown_player', 'No player has that name. Check the spelling, macrons included.'],
    ['rate_limited', 'You’ve sent 20 requests in the last 24 hours. Try again later.'],
    ['too_many_friends', 'The most friends a player can have is 100.'],
    ['server_unavailable', 'The game server can’t be reached. Check your connection.'],
  ])('explains %s and keeps what was typed', async (code, words) => {
    // Only the first is about the name.
    const invalid = code === 'unknown_player';
    const { add, onSent, user } = setup(() => Promise.reject(new GameError(code)));

    await add('Nobody');

    expect(screen.getByRole('alert')).toHaveTextContent(words);
    expect(screen.getByTestId('friend-name')).toHaveValue('Nobody');
    expect(screen.getByTestId('friend-name')).toHaveAttribute('aria-invalid', String(invalid));
    expect(screen.getByTestId('friend-name')).toHaveAccessibleDescription(words);
    expect(onSent).not.toHaveBeenCalled();

    await user.type(screen.getByTestId('friend-name'), 'x');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['Tūī', 'tŪĪ', ' tūī '])('says "That’s you." to %j without asking', async (name) => {
    const { add, api } = setup();

    await add(name);

    expect(screen.getByRole('alert')).toHaveTextContent('That’s you.');
    expect(api.friendRequest).not.toHaveBeenCalled();
  });

  it('asks nothing for a blank name', async () => {
    const { add, api } = setup();

    await add('   ');

    expect(api.friendRequest).not.toHaveBeenCalled();
  });

  it('is busy while it asks, and asks once', async () => {
    const answer = deferred<Friends>();
    const { add, api, user } = setup(() => answer.promise);

    await add('Kererū');
    await user.click(screen.getByTestId('friend-send'));

    expect(api.friendRequest).toHaveBeenCalledOnce();
    expect(screen.getByTestId('friend-send')).toHaveAttribute('aria-busy', 'true');
    await act(async () => answer.resolve(NOBODY));
    expect(screen.getByTestId('friend-send')).not.toHaveAttribute('aria-busy');
  });
});
