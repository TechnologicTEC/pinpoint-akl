import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AccountProvider, type AccountApi, type AccountOutcome } from '../../online/account';
import { AccountError } from '../../online/accountApi';
import { deferred } from '../../test/helpers';
import { AccountCard } from './AccountCard';

const GUEST = /You’re playing as a guest, so your progress lives in this browser/;
const KEPT = 'Your progress is kept with Google.';
const TAKEN =
  'That Google account already has its own progress here. You can switch to it. ' +
  'This browser’s guest progress stays behind and isn’t merged.';

/** An account where Google is set up, no trip has just ended, and every trip begins. */
function fakeAccount(overrides: Partial<AccountApi> = {}) {
  return {
    googleReady: vi.fn<AccountApi['googleReady']>().mockResolvedValue(true),
    keepProgress: vi.fn<AccountApi['keepProgress']>().mockResolvedValue(),
    switchAccount: vi.fn<AccountApi['switchAccount']>().mockResolvedValue(),
    signOut: vi.fn<AccountApi['signOut']>().mockResolvedValue(),
    takeOutcome: vi.fn<AccountApi['takeOutcome']>().mockResolvedValue(null),
    ...overrides,
  };
}

/** As takeOutcome does: the outcome the first time, and then nothing. */
const ended = (outcome: AccountOutcome) => ({
  takeOutcome: vi
    .fn<AccountApi['takeOutcome']>()
    .mockResolvedValueOnce(outcome)
    .mockResolvedValue(null),
});

async function renderCard(
  account: AccountApi | null,
  isGuest: boolean | null | undefined = true,
) {
  render(
    <StrictMode>
      <AccountProvider api={account}>
        <AccountCard isGuest={isGuest} nickname="Kererū" />
      </AccountProvider>
    </StrictMode>,
  );
  await act(async () => {}); // the answers that are ready
  return userEvent.setup();
}

const card = () => screen.getByTestId('account-card');
const keep = () => screen.queryByTestId('account-keep');

describe('AccountCard, for a guest', () => {
  it('says where the progress lives, and offers to keep it with Google', async () => {
    const account = fakeAccount();
    const user = await renderCard(account);

    expect(card()).toHaveTextContent(GUEST);
    expect(card()).toHaveTextContent(/same button finds your account again on another device/);
    expect(screen.queryByRole('status')).toBeEmptyDOMElement();
    await user.click(screen.getByRole('button', { name: 'Keep my progress with Google' }));

    expect(account.keepProgress).toHaveBeenCalledOnce();
    expect(keep()).toHaveAttribute('aria-busy', 'true');
    await user.click(keep()!);
    expect(account.keepProgress).toHaveBeenCalledOnce();
  });

  it('can be pressed again when the browser’s Back brings the page back as it was', async () => {
    const user = await renderCard(fakeAccount());
    await user.click(keep()!);

    act(() => void window.dispatchEvent(new Event('pageshow')));

    expect(keep()).not.toHaveAttribute('aria-busy');
  });

  it('has no button until the server says that Google is set up', async () => {
    const ready = deferred<boolean>();
    await renderCard(fakeAccount({ googleReady: () => ready.promise }));
    expect(card()).toHaveTextContent(GUEST);
    expect(card()).not.toHaveTextContent('Google');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    await act(async () => ready.resolve(true));

    expect(keep()).toBeInTheDocument();
  });

  it('has no button when Google is not set up', async () => {
    await renderCard(fakeAccount({ googleReady: () => Promise.resolve(false) }));

    expect(card()).toHaveTextContent(GUEST);
    expect(card()).not.toHaveTextContent('Google');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('asks nothing of a server that does not say who is a guest', async () => {
    const account = fakeAccount();
    render(
      <AccountProvider api={account}>
        <AccountCard isGuest={undefined} nickname="Kererū" />
      </AccountProvider>,
    );
    await act(async () => {});

    expect(card()).toHaveTextContent(GUEST);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(account.googleReady).not.toHaveBeenCalled();
  });

  it('works with no account to speak of', async () => {
    await renderCard(null);
    expect(card()).toHaveTextContent(GUEST);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    [new AccountError('not_set_up'), 'Saving progress with Google isn’t switched on for this site yet.'],
    [new AccountError('failed'), /Google sign-in didn’t open\. .*[Tt]ry again\./],
    [new Error('boom'), /Google sign-in didn’t open/],
  ])('says why the trip did not begin: %s', async (reason, words) => {
    const user = await renderCard(
      fakeAccount({ keepProgress: vi.fn().mockRejectedValue(reason) }),
    );
    await user.click(keep()!);

    expect(screen.getByRole('alert')).toHaveTextContent(words);
    expect(keep()).not.toHaveAttribute('aria-busy');
    expect(keep()).toHaveFocus();
  });
});

describe('AccountCard, after a trip to Google', () => {
  it.each<[AccountOutcome, boolean, RegExp]>([
    ['linked', false, /open this account with Google on any device/],
    ['switched', false, /You’re now playing as Kererū/],
    ['cancelled', true, /cancelled.*progress is still here/],
    ['failed', true, /didn’t work.*progress is still here/],
  ])('announces %s, and moves the focus to it', async (outcome, isGuest, words) => {
    const account = fakeAccount(ended(outcome));
    await renderCard(account, isGuest);

    const news = screen.getByRole('status');
    expect(news).toHaveTextContent(words);
    expect(news).toHaveFocus();
  });

  it.each<AccountOutcome>(['failed', 'taken'])('goes by the server when it has kept the progress although the way back said %s', async (outcome) => {
    await renderCard(fakeAccount(ended(outcome)), false);

    expect(card()).toHaveTextContent(KEPT);
    expect(screen.getByRole('status')).toHaveTextContent(/open this account with Google/);
    expect(card()).not.toHaveTextContent(/switch to it/);
    expect(screen.queryByTestId('account-switch')).not.toBeInTheDocument();
  });

  it('leaves the focus alone when no trip has ended', async () => {
    await renderCard(fakeAccount());
    expect(document.body).toHaveFocus();
  });

  it('a Google account that is taken: offers to switch to it', async () => {
    const account = fakeAccount(ended('taken'));
    const user = await renderCard(account);
    expect(screen.getByRole('status')).toHaveTextContent(TAKEN);
    expect(screen.getByRole('status')).toHaveFocus();
    expect(keep()).not.toBeInTheDocument();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Switch to that account' })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(account.switchAccount).toHaveBeenCalledOnce();
    expect(account.keepProgress).not.toHaveBeenCalled();
    expect(screen.getByTestId('account-switch')).toHaveAttribute('aria-busy', 'true');
  });

  it('a Google account that is taken: or to stay', async () => {
    const user = await renderCard(fakeAccount(ended('taken')));

    await user.click(screen.getByRole('button', { name: 'Stay here' }));

    expect(screen.queryByTestId('account-switch')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByText(GUEST)).toHaveFocus(); // the button that had it is gone
    await user.tab();
    expect(keep()).toHaveFocus();
  });

  it('keeps the offer when the switch does not begin', async () => {
    const user = await renderCard(
      fakeAccount({
        ...ended('taken'),
        switchAccount: vi.fn().mockRejectedValue(new AccountError('failed')),
      }),
    );

    await user.click(screen.getByTestId('account-switch'));

    expect(screen.getByRole('alert')).toHaveTextContent(/didn’t open/);
    expect(screen.getByTestId('account-switch')).toHaveFocus();
  });
});

describe('AccountCard, for a player kept with Google', () => {
  it('says so, and that signing out loses nothing', async () => {
    const account = fakeAccount();
    const user = await renderCard(account, false);
    expect(card()).toHaveTextContent(KEPT);
    expect(card()).not.toHaveTextContent(GUEST);
    expect(keep()).not.toBeInTheDocument();
    expect(account.googleReady).not.toHaveBeenCalled();

    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(signOut).toHaveAttribute('data-testid', 'account-sign-out');
    expect(signOut).toHaveAccessibleDescription(/loses nothing.*this browser.*new guest/);
    await user.click(signOut);

    expect(account.signOut).toHaveBeenCalledOnce();
    await waitFor(() => expect(signOut).toHaveAttribute('aria-busy', 'true'));
  });

  it('says when signing out did not work', async () => {
    const user = await renderCard(
      fakeAccount({ signOut: vi.fn().mockRejectedValue(new AccountError('failed')) }),
      false,
    );

    await user.click(screen.getByTestId('account-sign-out'));

    expect(screen.getByRole('alert')).toHaveTextContent(/You’re still signed in/);
    expect(screen.getByTestId('account-sign-out')).not.toHaveAttribute('aria-busy');
  });
});
