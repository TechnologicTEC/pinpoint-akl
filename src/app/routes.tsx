import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { HomePage } from '../features/home/HomePage';
import { PlayPage } from '../features/play/PlayPage';
import { GameScreen } from '../game/GameScreen';
import { AppLayout } from './AppLayout';
import { NotFoundPage } from './NotFoundPage';
import { Root, type PageHandle } from './Root';
import { RouteErrorPage } from './RouteErrorPage';

const titled = (title: string): PageHandle => ({ title });

const pages: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/play', element: <PlayPage />, handle: titled('Choose a map') },
      { path: '/about', element: <AboutPage />, handle: titled('About and credits') },
      { path: '*', element: <NotFoundPage />, handle: titled('Page not found') },
    ],
  },
  // Outside the layout: the game screen is full-bleed and draws its own controls.
  { path: '/game/:gameId', element: <GameScreen />, handle: titled('Solo game') },
];

export const routes: RouteObject[] = [
  {
    element: <Root />,
    // One level below Root, which then stays to look after the way out of the error page.
    children: [{ errorElement: <RouteErrorPage />, children: pages }],
  },
];
