import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from '../api/context';
import { fakeApi } from '../test/helpers';
import { App } from './App';

function renderAt(hash: string) {
  window.location.hash = hash;
  return render(
    <ApiProvider api={fakeApi()}>
      <App />
    </ApiProvider>,
  );
}

describe('App routing', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('shows the home page at #/', () => {
    renderAt('#/');
    expect(screen.getByRole('heading', { level: 1, name: 'Pinpoint AKL' })).toBeInTheDocument();
  });

  it('shows a not-found page with a way home for an unknown route', () => {
    renderAt('#/nope');
    expect(screen.getByText(/not found/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '#/');
  });
});

describe('App chrome', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it.each(['#/', '#/nope'])(
    'puts the header on %s, linking home and to the play picker',
    (hash) => {
      renderAt(hash);
      const header = within(screen.getByRole('banner'));
      expect(header.getByRole('link', { name: 'Pinpoint AKL' })).toHaveAttribute('href', '#/');
      expect(header.getByRole('link', { name: 'Play' })).toHaveAttribute('href', '#/play');
      expect(screen.getByRole('main')).toBeInTheDocument();
    },
  );

  it('leaves the header off the game screen', () => {
    const { container } = renderAt('#/game/abc');
    expect(container).not.toBeEmptyDOMElement();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pinpoint AKL' })).not.toBeInTheDocument();
  });
});
