import type { ComponentType } from "react";
import type { RouteObject } from "react-router";
import { AboutPage } from "../features/about/AboutPage";
import { ChallengePage } from "../features/challenge/ChallengePage";
import { DailyPage } from "../features/daily/DailyPage";
import { HomePage } from "../features/home/HomePage";
import { PartyHomePage } from "../features/party/PartyHomePage";
import { PartyPage } from "../features/party/PartyPage";
import { PlayPage } from "../features/play/PlayPage";
import { GameScreen } from "../game/GameScreen";
import { AppLayout } from "./AppLayout";
import { NotFoundPage } from "./NotFoundPage";
import { Root, type PageHandle } from "./Root";
import { RouteErrorPage } from "./RouteErrorPage";

const titled = (title: string): PageHandle => ({ title });

/** A page fetched when it is first opened, to keep the first load small. */
function page<Name extends string>(
  load: () => Promise<Record<Name, ComponentType>>,
  name: Name,
): () => Promise<{ Component: ComponentType }> {
  return async () => ({ Component: (await load())[name] });
}

const pages: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/play", element: <PlayPage />, handle: titled("Choose a map") },
      {
        path: "/daily",
        element: <DailyPage />,
        handle: titled("Daily challenge"),
      },
      {
        path: "/c/:slug",
        element: <ChallengePage />,
        handle: titled("Challenge"),
      },
      {
        path: "/streak",
        lazy: page(() => import("../features/streak/StreakPage"), "StreakPage"),
        handle: titled("Suburb Streak"),
      },
      { path: "/party", element: <PartyHomePage />, handle: titled("Party") },
      {
        path: "/ranked",
        lazy: page(() => import("../features/ranked/RankedPage"), "RankedPage"),
        handle: titled("Ranked duels"),
      },
      {
        path: "/maps",
        lazy: page(() => import("../features/maps/MapsPage"), "MapsPage"),
        handle: titled("Maps"),
      },
      {
        path: "/maps/new",
        lazy: page(() => import("../features/maps/NewMapPage"), "NewMapPage"),
        handle: titled("New map"),
      },
      {
        path: "/maps/:id/edit",
        lazy: page(() => import("../features/maps/EditMapPage"), "EditMapPage"),
        handle: titled("Edit map"),
      },
      {
        path: "/explore",
        lazy: page(
          () => import("../features/explore/ExplorePage"),
          "ExplorePage",
        ),
        handle: titled("Explore"),
      },
      {
        path: "/friends",
        lazy: page(
          () => import("../features/friends/FriendsPage"),
          "FriendsPage",
        ),
        handle: titled("Friends"),
      },
      {
        path: "/leaderboards",
        lazy: page(
          () => import("../features/leaderboards/LeaderboardsPage"),
          "LeaderboardsPage",
        ),
        handle: titled("Leaderboards"),
      },
      {
        path: "/profile/:id?",
        lazy: page(
          () => import("../features/profile/ProfilePage"),
          "ProfilePage",
        ),
        handle: titled("Profile"),
      },
      {
        path: "/admin/pool",
        lazy: page(() => import("../features/admin/PoolPage"), "PoolPage"),
        handle: titled("Location pool"),
      },
      {
        path: "/about",
        element: <AboutPage />,
        handle: titled("About and credits"),
      },
      {
        path: "*",
        element: <NotFoundPage />,
        handle: titled("Page not found"),
      },
    ],
  },
  // Outside the layout: the game screen is full-bleed and draws its own controls.
  // It gives its own title once it knows what kind of game it is.
  { path: "/game/:gameId", element: <GameScreen />, handle: titled("Game") },
  // Outside it too: a party's match is full-bleed, so the lobby draws its own header.
  { path: "/party/:code", element: <PartyPage />, handle: titled("Party") },
];

export const routes: RouteObject[] = [
  {
    element: <Root />,
    // Nothing is shown for the moment a page opened directly takes to arrive.
    hydrateFallbackElement: <></>,
    // One level below Root, which then stays to look after the way out of the error page.
    children: [{ errorElement: <RouteErrorPage />, children: pages }],
  },
];
