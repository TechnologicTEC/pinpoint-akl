import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api/context';
import { App } from '../../app/App';
import type { OnlineApi } from '../../lib/onlineTypes';
import { OnlineProvider } from '../../online/OnlineProvider';
import { fakeApi, fakeOnline, TEST_MAPS } from '../../test/helpers';

function renderAt(hash: string, online: OnlineApi | null = null) {
  window.location.hash = hash;
  return render(
    <ApiProvider api={fakeApi({ listMaps: () => Promise.resolve(TEST_MAPS) })}>
      <OnlineProvider api={online}>
        <App />
      </OnlineProvider>
    </ApiProvider>,
  );
}

afterEach(() => {
  window.location.hash = '';
});

describe('AboutPage', () => {
  it('is served at #/about, inside the chrome', () => {
    renderAt('#/about');

    const page = within(screen.getByRole('main')).getByTestId('about-page');
    expect(
      within(page).getByRole('heading', { level: 1, name: 'About and credits' }),
    ).toBeInTheDocument();
  });

  it.each([
    [
      'Google Maps/Google Earth Additional Terms of Service',
      'https://maps.google.com/help/terms_maps.html',
    ],
    ['Google Privacy Policy', 'https://policies.google.com/privacy'],
  ])('opens the %s in a new tab', (name, href) => {
    renderAt('#/about');

    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('says it uses Google Maps Platform, who it is for and where games are kept', () => {
    renderAt('#/about');

    const page = screen.getByTestId('about-page');
    expect(page).toHaveTextContent('Google Maps Platform');
    expect(page).toHaveTextContent(/general audience and is not directed at children/);
    expect(page).toHaveTextContent(/Games are stored only in this browser/);
    expect(page).not.toHaveTextContent(/guest account/);
  });

  it('with a server, says what it keeps about a visitor and which games stay in the browser', () => {
    renderAt('#/about', fakeOnline({ getProfile: () => new Promise(() => {}) }));

    const page = screen.getByTestId('about-page');
    expect(page).toHaveTextContent(/guest account/);
    expect(page).toHaveTextContent(/your nickname, your games with every guess and score/);
    expect(page).toHaveTextContent(/Other players can see your nickname/);
    expect(page).toHaveTextContent(/Clearing your browser data does not delete what the server keeps/);
    expect(page).toHaveTextContent(/games on a map that isn’t online yet/i);
    expect(page).not.toHaveTextContent(/stored only in this browser/);
  });

  it('with a server, says what it keeps of a Google account, and what for', () => {
    renderAt('#/about', fakeOnline({ getProfile: () => new Promise(() => {}) }));

    const page = screen.getByTestId('about-page');
    expect(page).toHaveTextContent(/keep your progress with Google/);
    expect(page).toHaveTextContent(
      /also keeps the name, email address and picture address that Google gives it/,
    );
    expect(page).toHaveTextContent(/used only to sign you in, and other players never see them/);
  });

  it('without a server, says nothing of signing in', () => {
    renderAt('#/about');
    expect(screen.getByTestId('about-page')).not.toHaveTextContent(/progress with Google/);
  });

  it.each([
    'Contains data sourced from the LINZ Data Service licensed for reuse under CC BY 4.0 (simplified)',
    'Road data © OpenStreetMap contributors, via Overture Maps Foundation, ODbL',
  ])('shows the credit line "%s" word for word', (credit) => {
    renderAt('#/about');

    expect(screen.getByText(credit)).toBeInTheDocument();
  });

  it('links to the source code', () => {
    renderAt('#/about');

    expect(screen.getByRole('link', { name: /source code/i })).toHaveAttribute(
      'href',
      'https://github.com/TechnologicTEC/pinpoint-akl',
    );
  });
});

describe('About link', () => {
  it.each(['#/', '#/play'])('is in the footer on %s', async (hash) => {
    renderAt(hash);
    // Lets the play picker finish loading its maps before the test ends.
    if (hash === '#/play') await screen.findByRole('group', { name: 'Map' });

    const link = within(screen.getByRole('contentinfo')).getByTestId('about-link');
    expect(link).toHaveAccessibleName('About and credits');
    expect(link).toHaveAttribute('href', '#/about');
  });

  it('stays off the game screen', () => {
    const { container } = renderAt('#/game/x');

    expect(container).not.toBeEmptyDOMElement();
    expect(screen.queryByTestId('about-link')).not.toBeInTheDocument();
  });
});
