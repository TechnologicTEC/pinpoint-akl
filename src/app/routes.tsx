import type { RouteObject } from 'react-router';
import { HomePage } from '../features/home/HomePage';
import { PlayPage } from '../features/play/PlayPage';
import { GameScreen } from '../game/GameScreen';
import { NotFoundPage } from './NotFoundPage';

export const routes: RouteObject[] = [
  { path: '/', element: <HomePage /> },
  { path: '/play', element: <PlayPage /> },
  { path: '/game/:gameId', element: <GameScreen /> },
  { path: '*', element: <NotFoundPage /> },
];
