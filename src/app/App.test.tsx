import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('App navigation', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it.each([
    ['#/', 'Pinpoint AKL'],
    ['#/play', 'Choose a map | Pinpoint AKL'],
    ['#/about', 'About and credits | Pinpoint AKL'],
    ['#/nope', 'Page not found | Pinpoint AKL'],
    ['#/game/abc', 'Solo game | Pinpoint AKL'],
  ])('gives %s the title "%s"', (hash, title) => {
    renderAt(hash);
    expect(document.title).toBe(title);
  });

  it('leaves the focus alone on the first page', () => {
    renderAt('#/');
    expect(document.body).toHaveFocus();
  });

  it('moves the title and the focus to each page that is opened', async () => {
    const user = userEvent.setup();
    renderAt('#/');

    await user.click(screen.getByRole('link', { name: 'About and credits' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'About and credits' })).toHaveFocus(),
    );
    expect(document.title).toBe('About and credits | Pinpoint AKL');

    await user.click(screen.getByRole('link', { name: 'Pinpoint AKL' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Pinpoint AKL' })).toHaveFocus(),
    );
    expect(document.title).toBe('Pinpoint AKL');
  });

  it('opens each page at the top', async () => {
    const user = userEvent.setup();
    renderAt('#/');
    vi.mocked(window.scrollTo).mockClear();

    await user.click(screen.getByRole('link', { name: 'About and credits' }));

    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 0));
  });
});
