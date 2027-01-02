import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { deferred } from '../../test/helpers';
import { LeaveParty } from './LeaveParty';

function show(onLeave: () => Promise<void>) {
  const router = createMemoryRouter(
    [
      { path: '/party/:code', element: <LeaveParty onLeave={onLeave} /> },
      { path: '/party', element: <h1>Start or join</h1> },
    ],
    { initialEntries: ['/party/ABC234'] },
  );
  render(<RouterProvider router={router} />);
  return userEvent.setup();
}

describe('LeaveParty', () => {
  it('asks first, and then leaves and goes to the party page, by keyboard alone', async () => {
    const left = deferred<void>();
    const onLeave = vi.fn(() => left.promise);
    const user = show(onLeave);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Leave party' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: 'Leave this party?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus();
    expect(onLeave).not.toHaveBeenCalled();

    await user.tab({ shift: true });
    await user.keyboard('{Enter}');
    expect(onLeave).toHaveBeenCalledOnce();
    expect(screen.getByText('Leaving…')).toBeInTheDocument();
    await act(async () => left.resolve());
    expect(await screen.findByText('Start or join')).toBeInTheDocument();
  });

  it.each(['Escape', 'the button'])('stays with %s, and gives the focus back', async (way) => {
    const onLeave = vi.fn();
    const user = show(onLeave);
    await user.click(screen.getByTestId('match-leave'));

    if (way === 'Escape') await user.keyboard('{Escape}');
    else await user.click(screen.getByRole('button', { name: 'Stay' }));

    expect(screen.getByTestId('match-leave')).toHaveFocus();
    expect(onLeave).not.toHaveBeenCalled();
  });
});
