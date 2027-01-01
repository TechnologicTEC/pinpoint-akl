import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReactionBar } from './ReactionBar';

const nameOf = (playerId: string) => (playerId === 'p2' ? 'Kererū' : 'Ruru');

describe('ReactionBar', () => {
  it.each([
    ['wave', 'Wave'],
    ['gg', 'GG'],
    ['wow', 'Wow'],
    ['ha', 'Ha'],
    ['hmm', 'Hmm'],
    ['ouch', 'Ouch'],
  ])('reaction-%s is labelled %s and sends it', async (kind, label) => {
    const onReact = vi.fn();
    render(<ReactionBar reactions={[]} nameOf={nameOf} note={null} onReact={onReact} />);

    const button = screen.getByTestId(`reaction-${kind}`);
    expect(button).toHaveTextContent(label);
    await userEvent.click(button);

    expect(onReact.mock.calls).toEqual([[kind]]);
    expect(screen.getAllByRole('button')).toHaveLength(6);
  });

  it('shows what arrives beside the name of who sent it, and announces only what is new', () => {
    const bar = (reactions: Parameters<typeof ReactionBar>[0]['reactions']) => (
      <ReactionBar reactions={reactions} nameOf={nameOf} note={null} onReact={() => {}} />
    );
    const { rerender } = render(bar([]));
    const region = screen.getByTestId('reactions'); // there before anything arrives in it
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).not.toHaveAttribute('aria-atomic', 'true');

    rerender(
      bar([
        { id: 1, playerId: 'p2', kind: 'gg' },
        { id: 2, playerId: 'p3', kind: 'ouch' },
      ]),
    );
    expect(screen.getByTestId('reactions')).toBe(region);
    expect([...region.children].map((child) => child.textContent)).toEqual([
      'Kererū: GG',
      'Ruru: Ouch',
    ]);

    rerender(bar([{ id: 2, playerId: 'p3', kind: 'ouch' }]));
    expect(region).toHaveTextContent(/^Ruru: Ouch$/);
  });

  it('says why one was not sent', () => {
    render(
      <ReactionBar reactions={[]} nameOf={nameOf} note="Slow down a moment." onReact={() => {}} />,
    );
    expect(screen.getByText('Slow down a moment.')).toHaveAttribute('role', 'status');
  });
});
