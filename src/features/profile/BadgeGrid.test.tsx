import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Profile } from '../../lib/onlineTypes';
import { BadgeGrid } from './BadgeGrid';

const badge = (
  slug: string,
  name: string,
  description: string,
  awardedAt: string | null = null,
): Profile['badges'][number] => ({ slug, name, description, awardedAt });

// Noon UTC on New Year's Eve is already New Year's Day in Auckland.
const BADGES = [
  badge('first_game', 'First game', 'Finish a game.', '2026-12-31T12:00:00Z'),
  badge('perfect_round', 'Bullseye', 'Score a perfect 5,000 in a round.'),
  badge('big_game', 'Twenty thousand', 'Score 20,000 or more in a five-round game.'),
  badge('daily_7', 'Seven days running', 'Play the daily challenge seven days in a row.'),
  badge('streak_10', 'Ten suburbs straight', 'Name ten suburbs in a row in Suburb Streak.'),
  badge('first_win', 'First win', 'Win a multiplayer match.'),
  badge('first_map', 'Map maker', 'Publish a map of your own.'),
];

const items = () => within(screen.getByRole('list', { name: 'Badges' })).getAllByRole('listitem');

describe('BadgeGrid', () => {
  it('shows all seven badges in the order given, each with how to earn it', () => {
    render(<BadgeGrid badges={BADGES} />);

    expect(items()).toHaveLength(7);
    items().forEach((item, index) => {
      expect(within(item).getByRole('heading', { level: 3 })).toHaveTextContent(BADGES[index].name);
      expect(item).toHaveTextContent(BADGES[index].description);
    });
  });

  it('dates an earned badge by the Auckland day, and marks the rest as not yet earned', () => {
    render(<BadgeGrid badges={BADGES} />);
    const [earned, ...rest] = items();

    expect(earned).toHaveTextContent('Earned 1 Jan 2027');
    expect(earned).not.toHaveTextContent('Not yet earned');
    expect(within(earned).getByText('1 Jan 2027')).toHaveAttribute(
      'datetime',
      '2026-12-31T12:00:00Z',
    );
    for (const item of rest) expect(item).toHaveTextContent('Not yet earned');
  });
});
