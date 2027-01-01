import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { HomePage } from '../features/home/HomePage';
import { PlayPage } from '../features/play/PlayPage';
import { GameScreen } from '../game/GameScreen';
import { AppLayout } from './AppLayout';
import { NotFoundPage } from './NotFoundPage';

export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/play', element: <PlayPage /> },
      { path: '/about', element: <AboutPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // Outside the layout: the game screen is full-bleed and draws its own controls.
  { path: '/game/:gameId', element: <GameScreen /> },
];
