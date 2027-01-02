import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { NewBadges } from './NewBadges';

it('lists each new badge by name', () => {
  render(
    <NewBadges
      badges={[
        { slug: 'first_game', name: 'First game', description: 'Finish a game.' },
        { slug: 'big_game', name: 'Big game', description: 'Score 20,000 in one game.' },
      ]}
    />,
  );
  expect(screen.getByRole('list', { name: 'New badges' })).toBeInTheDocument();
  expect(screen.getAllByTestId('summary-badge').map((badge) => badge.textContent)).toEqual([
    'New badge: First game',
    'New badge: Big game',
  ]);
});

it('is not there without one', () => {
  const { container } = render(<NewBadges badges={[]} />);
  expect(container).toBeEmptyDOMElement();
});
