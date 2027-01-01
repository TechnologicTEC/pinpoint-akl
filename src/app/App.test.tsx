import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App';

function renderAt(hash: string) {
  window.location.hash = hash;
  render(<App />);
}

describe('App routing', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('shows the home page at #/', () => {
    renderAt('#/');
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('shows a not-found page with a way home for an unknown route', () => {
    renderAt('#/nope');
    expect(screen.getByText(/not found/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '#/');
  });
});
