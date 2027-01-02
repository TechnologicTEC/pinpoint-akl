import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/context';
import type { OnlineApi, Profile } from '../lib/onlineTypes';
import { GameError } from '../lib/types';
import { OnlineProvider } from '../online/OnlineProvider';
import { PartyProvider } from '../party/context';
import { fakeApi, fakeOnline } from '../test/helpers';
import { App } from './App';

function renderAt(hash: string, online: OnlineApi | null = null) {
  window.location.hash = hash;
  return render(
    <ApiProvider api={fakeApi()}>
      <OnlineProvider api={online}>
        <PartyProvider api={null}>
          <App />
        </PartyProvider>
      </OnlineProvider>
    </ApiProvider>,
  );
}

// Only the nickname is read here; the profile page also needs the XP and badges to draw.
const signedIn = () =>
  fakeOnline({
    getProfile: () => Promise.resolve({ nickname: 'Tūī', xp: 0, badges: [] } as unknown as Profile),
  });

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

  it('gives a party lobby a header of its own, outside the layout', () => {
    renderAt('#/party/ABC234');
    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('link', { name: 'Pinpoint AKL' })).toHaveAttribute('href', '#/');
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('about-link')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Party' })).toBeInTheDocument();
    expect(document.title).toBe('Party | Pinpoint AKL');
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
    ['#/game/abc', 'Game | Pinpoint AKL'], // until the kind of game is known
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

describe('App features', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('has the eight links in order', () => {
    renderAt('#/');
    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Play', '#/play'],
      ['Daily', '#/daily'],
      ['Streak', '#/streak'],
      ['Party', '#/party'],
      ['Ranked', '#/ranked'],
      ['Maps', '#/maps'],
      ['Explore', '#/explore'],
      ['Leaderboards', '#/leaderboards'],
    ]);
  });

  it('shows the nickname link when online, and it goes to /profile', async () => {
    const user = userEvent.setup();
    renderAt('#/', signedIn());

    const link = await screen.findByTestId('nav-profile');
    expect(link).toHaveTextContent('Tūī');
    expect(link).toHaveAttribute('href', '#/profile');

    await user.click(link);

    expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/profile');
  });

  // The site goes live before the server's Phase 4 functions: until then a profile has no rating
  // and no friends. The fake server rejects every other call.
  it('puts only the nickname after the links for a profile without friends or rating', async () => {
    renderAt('#/', signedIn());
    await screen.findByTestId('nav-profile');

    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(links).toHaveLength(9);
    expect(links[8]).toHaveTextContent(/^Tūī$/);
    expect(screen.queryByTestId('offline-notice')).not.toBeInTheDocument();
  });

  it('shows no nickname link and no notice without a server', () => {
    renderAt('#/');
    expect(screen.queryByTestId('nav-profile')).not.toBeInTheDocument();
    expect(screen.queryByTestId('offline-notice')).not.toBeInTheDocument();
  });

  it('puts the offline notice under the header when the server cannot be reached', async () => {
    renderAt(
      '#/',
      fakeOnline({ getProfile: () => Promise.reject(new GameError('server_unavailable')) }),
    );

    const notice = await screen.findByTestId('offline-notice');
    expect(screen.getByRole('banner').nextElementSibling).toBe(notice);
    expect(screen.queryByTestId('nav-profile')).not.toBeInTheDocument();
  });

  it.each([
    ['/daily', 'Daily challenge'],
    ['/c/abcd2345', 'Challenge'],
    ['/streak', 'Suburb Streak'],
    ['/party', 'Party'],
    ['/ranked', 'Ranked duels'],
    ['/maps', 'Maps'],
    ['/maps/new', 'New map'],
    ['/maps/abcd2345/edit', 'Edit map'],
    ['/explore', 'Explore'],
    ['/friends', 'Friends'],
    ['/leaderboards', 'Leaderboards'],
    ['/profile', 'Profile'],
    ['/profile/some-id', 'Profile'],
    ['/admin/pool', 'Location pool'],
  ])('%s opens a page with its own title', async (path, title) => {
    renderAt(`#${path}`);
    // Some pages are fetched when they are first opened.
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(`${title} | Pinpoint AKL`));
  });
});

// jsdom applies no stylesheet, so a narrow screen is stood for by the class that hides the
// links below 1,024 px.
describe('App menu', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  function menu() {
    const button = screen.getByRole('button', { name: 'Menu' });
    const links = document.getElementById(button.getAttribute('aria-controls')!)!;
    return { button, links };
  }

  function expectMenu(open: boolean) {
    const { button, links } = menu();
    expect(button).toHaveAttribute('aria-expanded', String(open));
    expect(links.classList.contains('max-lg:hidden')).toBe(!open);
  }

  it('opens and closes the links with the menu button', async () => {
    const user = userEvent.setup();
    renderAt('#/');
    expect(within(menu().links).getByRole('link', { name: 'Daily' })).toBeInTheDocument();
    expectMenu(false);

    await user.click(menu().button);
    expectMenu(true);

    await user.click(menu().button);
    expectMenu(false);
  });

  it('closes on Escape, and gives the focus back to the button', async () => {
    const user = userEvent.setup();
    renderAt('#/');
    await user.click(menu().button);
    await user.tab();
    expect(screen.getByRole('link', { name: 'Play' })).toHaveFocus();

    await user.keyboard('{Escape}');

    expectMenu(false);
    expect(menu().button).toHaveFocus();
  });

  it('closes when the focus goes on into the page, or back before it', async () => {
    const user = userEvent.setup();
    renderAt('#/');
    await user.click(menu().button);
    screen.getByRole('link', { name: 'Leaderboards' }).focus();
    expectMenu(true);
    await user.tab();
    expect(screen.getByTestId('play-now')).toHaveFocus();
    expectMenu(false);

    await user.click(menu().button);
    await user.tab({ shift: true });
    expectMenu(false);
  });

  it('closes when a page is opened, and stays closed on the way back', async () => {
    const user = userEvent.setup();
    renderAt('#/');
    await user.click(menu().button);

    await user.click(screen.getByRole('link', { name: 'Daily' }));
    await screen.findByRole('heading', { level: 1, name: 'Daily challenge' });
    expectMenu(false);

    window.history.back();
    await screen.findByRole('heading', { level: 1, name: 'Pinpoint AKL' });
    expectMenu(false);
  });
});
