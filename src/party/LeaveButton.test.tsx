import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { deferred } from '../test/helpers';
import { LeaveButton } from './LeaveButton';

function show(props: Omit<Parameters<typeof LeaveButton>[0], 'leave'> = {}) {
  const left = deferred<void>();
  const leave = vi.fn(() => left.promise);
  const router = createMemoryRouter(
    [
      { path: '/party/:code', element: <LeaveButton leave={leave} {...props} /> },
      { path: '/party', element: <h1>Party</h1> },
      { path: '/ranked', element: <h1>Ranked duels</h1> },
    ],
    { initialEntries: ['/party/ABC234'] },
  );
  render(<RouterProvider router={router} />);
  return { leave, left, user: userEvent.setup() };
}

describe('LeaveButton', () => {
  it('leaves the party, then goes to the party page', async () => {
    const { leave, left, user } = show();

    await user.click(screen.getByRole('button', { name: 'Leave party' }));

    expect(leave).toHaveBeenCalledOnce();
    expect(screen.getByTestId('lobby-leave')).toHaveTextContent('Leaving…');
    await act(async () => left.resolve());
    expect(await screen.findByRole('heading', { name: 'Party' })).toBeInTheDocument();
  });

  it('goes by another name and to another page when given them', async () => {
    const { left, user } = show({ to: '/ranked', label: 'Done' });

    await user.click(screen.getByRole('button', { name: 'Done' }));
    await act(async () => left.resolve());

    expect(await screen.findByRole('heading', { name: 'Ranked duels' })).toBeInTheDocument();
  });
});
