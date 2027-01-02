import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom lays nothing out and so cannot scroll. Its own scrollTo only logs an error, and it
// has no scrollIntoView. Some tests run without jsdom.
if (typeof window !== 'undefined') {
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
}

afterEach(cleanup);
