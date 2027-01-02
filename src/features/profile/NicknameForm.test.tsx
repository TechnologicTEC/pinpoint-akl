import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { OnlineApi, Profile } from '../../lib/onlineTypes';
import { GameError, type GameErrorCode } from '../../lib/types';
import { deferred, fakeOnline } from '../../test/helpers';
import { NicknameForm } from './NicknameForm';

const renamed = (nickname: string) => ({ nickname }) as Profile;

function renderForm(setNickname: OnlineApi['setNickname']) {
  const onSaved = vi.fn();
  render(<NicknameForm api={fakeOnline({ setNickname })} nickname="Tūī" onSaved={onSaved} />);
  return { onSaved, user: userEvent.setup() };
}

const input = () => screen.getByTestId('nickname-input');
const save = () => screen.getByTestId('nickname-save');

describe('NicknameForm', () => {
  it('starts with the current nickname in a labelled box', () => {
    renderForm(vi.fn());
    expect(screen.getByRole('textbox', { name: 'Nickname' })).toBe(input());
    expect(input()).toHaveValue('Tūī');
    expect(save()).toHaveTextContent('Save');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends what was typed as it is, and hands on the profile the server answers with', async () => {
    const answer = renamed('Kererū 2');
    const setNickname = vi.fn<OnlineApi['setNickname']>().mockResolvedValue(answer);
    const { user, onSaved } = renderForm(setNickname);

    await user.clear(input());
    await user.type(input(), 'Kererū 2');
    await user.click(save());

    expect(setNickname).toHaveBeenCalledExactlyOnceWith('Kererū 2');
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(answer);
    expect(screen.getByRole('status')).toHaveTextContent('Nickname saved.');
  });

  it('saves with the Enter key, and shows the name as the server stored it', async () => {
    const { user } = renderForm(() => Promise.resolve(renamed('Ruru')));

    await user.clear(input());
    await user.type(input(), 'ruru{Enter}');

    expect(input()).toHaveValue('Ruru');
  });

  it.each<[GameErrorCode, string]>([
    ['invalid_nickname', 'Use 3 to 20 letters, numbers and single spaces.'],
    ['nickname_taken', 'Someone already has that name.'],
  ])('explains %s beside the box, and keeps what was typed', async (code, message) => {
    const { user, onSaved } = renderForm(() => Promise.reject(new GameError(code)));

    await user.clear(input());
    await user.type(input(), 'ab');
    await user.click(save());

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(input()).toHaveAccessibleDescription(message);
    expect(input()).toBeInvalid();
    expect(input()).toHaveValue('ab');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('does not call the name wrong when it is the saving that failed', async () => {
    const { user } = renderForm(() => Promise.reject(new GameError('server_unavailable')));

    await user.click(save());

    expect(screen.getByRole('alert')).toHaveTextContent('Your nickname wasn’t saved. Try again.');
    expect(input()).toHaveAccessibleDescription('Your nickname wasn’t saved. Try again.');
    expect(input()).toBeValid();
  });

  it('drops the message once the name is edited', async () => {
    const { user } = renderForm(() => Promise.reject(new GameError('nickname_taken')));
    await user.click(save());

    await user.type(input(), 'x');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input()).toBeValid();
  });

  it('saves once however often it is pressed while the server is busy', async () => {
    const answer = deferred<Profile>();
    const setNickname = vi.fn<OnlineApi['setNickname']>().mockReturnValue(answer.promise);
    const { user } = renderForm(setNickname);

    await user.click(save());
    await user.click(save());
    await user.type(input(), '{Enter}');

    expect(setNickname).toHaveBeenCalledOnce();
    expect(save()).toHaveAttribute('aria-busy', 'true');
    await act(() => answer.resolve(renamed('Tūī')));
    expect(save()).not.toHaveAttribute('aria-busy');
  });
});
