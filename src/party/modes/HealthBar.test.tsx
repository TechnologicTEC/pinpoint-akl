import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HealthBar } from './HealthBar';

const fill = () => screen.getByRole('progressbar').firstElementChild as HTMLElement;

describe('HealthBar', () => {
  it('is a progress bar out of 6,000 with the number beside it', () => {
    render(<HealthBar name="Tūī" health={4_200} />);

    expect(screen.getByTestId('health-bar')).toHaveTextContent('Tūī');
    expect(screen.getByTestId('health-bar')).toHaveTextContent('4,200 of 6,000');
    const bar = screen.getByRole('progressbar', { name: 'Health of Tūī' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '6000');
    expect(bar).toHaveAttribute('aria-valuenow', '4200');
    expect(bar).toHaveAttribute('aria-valuetext', '4,200 of 6,000');
    expect(fill().style.getPropertyValue('--to')).toBe('70%');
    expect(fill().style.getPropertyValue('--from')).toBe('70%');
  });

  it('falls from what it was, without motion for those who want none', () => {
    render(<HealthBar name="Tūī" health={3_000} from={4_800} />);

    expect(fill().style.getPropertyValue('--from')).toBe('80%');
    expect(fill().style.getPropertyValue('--to')).toBe('50%');
    expect(fill()).toHaveClass('transition-[width]', 'starting:w-(--from)');
    expect(fill()).toHaveClass('motion-reduce:transition-none');
  });
});
