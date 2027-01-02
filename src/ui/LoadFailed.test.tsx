import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LoadFailed } from './LoadFailed';

/** A page whose maps fail to load once. It is asked again when the player says so. */
function Page({ slow = false }: { slow?: boolean }) {
  const [failed, setFailed] = useState(true);
  return (
    <>
      <h1>Choose a map</h1>
      {failed && <LoadFailed what="The maps" onRetry={() => !slow && setFailed(false)} />}
      <button onClick={() => setFailed(false)}>Elsewhere</button>
    </>
  );
}

const tryAgain = () => screen.getByRole('button', { name: 'Try again' });

describe('LoadFailed', () => {
  it('says what did not load, and asks again once for each press', async () => {
    const onRetry = vi.fn();
    render(<LoadFailed what="The maps" onRetry={onRetry} />);

    expect(screen.getByRole('alert')).toHaveTextContent('The maps didn’t load.');
    await userEvent.click(tryAgain());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('gives the focus to the page’s heading when the button goes from under it', async () => {
    render(<Page />);
    tryAgain().focus();
    await userEvent.keyboard('{Enter}');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('keeps the focus for as long as the button is there', async () => {
    render(<Page slow />);
    await userEvent.click(tryAgain());
    expect(tryAgain()).toHaveFocus();
  });

  it('leaves the focus alone when the player is somewhere else', async () => {
    render(<Page />);
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    await userEvent.click(elsewhere);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });
});
