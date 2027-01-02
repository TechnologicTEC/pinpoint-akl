import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { PoolPage } from '../features/admin/PoolPage';
import { ChallengePage } from '../features/challenge/ChallengePage';
import { DailyPage } from '../features/daily/DailyPage';
import { ExplorePage } from '../features/explore/ExplorePage';
import { FriendsPage } from '../features/friends/FriendsPage';
import { HomePage } from '../features/home/HomePage';
import { LeaderboardsPage } from '../features/leaderboards/LeaderboardsPage';
import { EditMapPage } from '../features/maps/EditMapPage';
import { MapsPage } from '../features/maps/MapsPage';
import { NewMapPage } from '../features/maps/NewMapPage';
import { PartyHomePage } from '../features/party/PartyHomePage';
import { PartyPage } from '../features/party/PartyPage';
import { PlayPage } from '../features/play/PlayPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { RankedPage } from '../features/ranked/RankedPage';
import { StreakPage } from '../features/streak/StreakPage';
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
      { path: '/daily', element: <DailyPage />, handle: titled('Daily challenge') },
      { path: '/c/:slug', element: <ChallengePage />, handle: titled('Challenge') },
      { path: '/streak', element: <StreakPage />, handle: titled('Suburb Streak') },
      { path: '/party', element: <PartyHomePage />, handle: titled('Party') },
      { path: '/ranked', element: <RankedPage />, handle: titled('Ranked duels') },
      { path: '/maps', element: <MapsPage />, handle: titled('Maps') },
      { path: '/maps/new', element: <NewMapPage />, handle: titled('New map') },
      { path: '/maps/:id/edit', element: <EditMapPage />, handle: titled('Edit map') },
      { path: '/explore', element: <ExplorePage />, handle: titled('Explore') },
      { path: '/friends', element: <FriendsPage />, handle: titled('Friends') },
      { path: '/leaderboards', element: <LeaderboardsPage />, handle: titled('Leaderboards') },
      { path: '/profile/:id?', element: <ProfilePage />, handle: titled('Profile') },
      { path: '/admin/pool', element: <PoolPage />, handle: titled('Location pool') },
      { path: '/about', element: <AboutPage />, handle: titled('About and credits') },
      { path: '*', element: <NotFoundPage />, handle: titled('Page not found') },
    ],
  },
  // Outside the layout: the game screen is full-bleed and draws its own controls.
  // It gives its own title once it knows what kind of game it is.
  { path: '/game/:gameId', element: <GameScreen />, handle: titled('Game') },
  // Outside it too: a party's match is full-bleed, so the lobby draws its own header.
  { path: '/party/:code', element: <PartyPage />, handle: titled('Party') },
];

export const routes: RouteObject[] = [
  {
    element: <Root />,
    // One level below Root, which then stays to look after the way out of the error page.
    children: [{ errorElement: <RouteErrorPage />, children: pages }],
  },
];
