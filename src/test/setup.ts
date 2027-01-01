import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// jsdom lays nothing out and so cannot scroll. Its own version only logs an error. Some tests
// run without jsdom.
if (typeof window !== 'undefined') window.scrollTo = vi.fn();

afterEach(cleanup);
