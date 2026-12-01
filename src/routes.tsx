import PeerIntroductions from "./components/PeerIntroductions";
import { Route, Routes } from "react-router";

import { SiteFrame } from "./components/SiteFrame";
import { GUIDE_PAGES, type RoutePages } from "./pages/registry";

/**
 * The route table, independent of which router encloses it and of how its
 * pages were loaded. The server renders it under a StaticRouter with eager
 * components; the client renders it under a BrowserRouter with lazy ones.
 * Keeping one copy is what stops the prerendered markup and the hydrated tree
 * from drifting apart -- a difference here is a hydration mismatch, which is
 * paid for by throwing the prerendered page away.
 *
 * No route has a Suspense boundary of its own. BrowserRouter makes every
 * navigation a transition, and a transition that suspends keeps the page on
 * screen until the next one can render; a boundary mounted by the navigation
 * would instead show its empty fallback at once, which was a blank page for
 * as long as a room route's code took to arrive.
 */
export const AppRoutes = ({ pages }: { pages: RoutePages }) => {
  const {
    Home,
    Rooms,
    Chat,
    TOS,
    Privacy,
    SessionLab,
    BlindChat,
    Guide,
    Explorer,
    Blog,
    BlogPost,
    NotFound,
    ChatLayout,
    RoomProviders,
  } = pages;

  return (
    <>
      <Routes>
        <Route element={<SiteFrame />}>
          <Route index element={<Home />} />
          <Route path='/privacy-policy' element={<Privacy />} />
          <Route path='/terms-of-service' element={<TOS />} />
          <Route path='/blind-chat' element={<BlindChat />} />
          <Route path='/blind-chat/demo' element={<BlindChat demo />} />
          <Route path='/session-lab' element={<SessionLab />} />
          {GUIDE_PAGES.map((page) => (
            <Route
              key={page}
              path={`/${page}`}
              element={<Guide page={page} />}
            />
          ))}
          {(["overview", "testnet", "mainnet"] as const).map((page) => (
            <Route
              key={page}
              path={page === "overview" ? "/explorer" : `/explorer/${page}`}
              element={<Explorer page={page} />}
            />
          ))}
          <Route path='/blog' element={<Blog />} />
          <Route path='/blog/:slug' element={<BlogPost />} />

          <Route path='*' element={<NotFound />} />
        </Route>
        <Route
          path='rooms'
          element={
            <RoomProviders>
              <ChatLayout />
            </RoomProviders>
          }
        >
          <Route index element={<Rooms />} />
        </Route>

        <Route
          path='r'
          element={
            <RoomProviders>
              <ChatLayout />
            </RoomProviders>
          }
        >
          <Route index element={<Chat />} />
        </Route>
      </Routes>
      <PeerIntroductions />
    </>
  );
};
