import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/context';
import { OnlineProvider } from '../online/OnlineProvider';
import { fakeApi } from '../test/helpers';
import { App } from './App';

// A tab left open while the site is published again asks for files that are no longer there.
vi.mock('../features/daily/DailyPage', () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // the router logs the failure
  window.location.hash = '#/daily';
  render(
    <ApiProvider api={fakeApi()}>
      <OnlineProvider api={null}>
        <App />
      </OnlineProvider>
    </ApiProvider>,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  window.location.hash = '';
});

const heading = () => screen.findByRole('heading', { level: 1, name: 'This page didn’t load' });

it('explains a failed load in our own words, and takes the focus', async () => {
  const shown = await heading();
  await waitFor(() => expect(shown).toHaveFocus());
  expect(screen.queryByText(/dynamically imported/)).not.toBeInTheDocument();
});

it('offers a reload', async () => {
  await heading();
  // jsdom cannot reload, nor let a test stand in for the reload, so this goes no further.
  expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled();
});

it('offers a way home that works', async () => {
  await heading();

  await userEvent.click(screen.getByRole('link', { name: 'Back to home' }));

  const home = await screen.findByRole('heading', { level: 1, name: 'Pinpoint AKL' });
  await waitFor(() => expect(home).toHaveFocus());
});
