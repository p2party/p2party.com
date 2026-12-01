import { useEffect } from "react";
import { BrowserRouter } from "react-router";

// import { ScreenOrientation } from "@capacitor/screen-orientation";

import { useDarkMode } from "usehooks-ts";
import { UniversalLinkProvider } from "./hooks/useUniversalLink";
import { AppRoutes } from "./routes";
import PeerIntroductions from "./components/PeerIntroductions";
import { lazyPages } from "./pages/registry";
import { useVisualViewport } from "./hooks/useVisualViewport";
import { NATIVE_BUILD } from "./lib/nativeShell";

import type { RoutePages } from "./pages/registry";

const App = ({ pages = lazyPages }: { pages?: RoutePages }) => {
  const { isDarkMode } = useDarkMode();
  useVisualViewport();

  // useEffect(() => {
  //   const controller = new AbortController();

  //   const setMobileUI = async () => {
  //     if (Capacitor.getPlatform() !== "web") {
  //       await ScreenOrientation.lock({ orientation: "portrait" });
  //     }
  //   };

  //   setMobileUI();

  //   return () => {
  //     controller.abort();
  //   };
  // }, []);

  // The theme follows the system appearance (prefers-color-scheme), so this
  // runs at start-up and again whenever the appearance changes while the app
  // is open.
  // Only the apps have a status bar to style, so only their bundle loads the
  // plugins that do it.
  useEffect(() => {
    if (!NATIVE_BUILD) return;
    Promise.all([
      import("@capacitor/core"),
      import("@capacitor/status-bar"),
      import("./protocol/systemBars"),
    ])
      .then(
        ([{ Capacitor, SystemBars }, { StatusBar }, { applySystemBarTheme }]) =>
          applySystemBarTheme(Capacitor.getPlatform(), isDarkMode, {
            systemBars: SystemBars,
            statusBar: StatusBar,
          }),
      )
      .catch((error: unknown) => {
        console.error("Could not style the status bar", error);
      });
  }, [isDarkMode]);

  return (
    <BrowserRouter>
      <UniversalLinkProvider>
        <AppRoutes pages={pages} />
        <PeerIntroductions />
      </UniversalLinkProvider>
    </BrowserRouter>
  );
};

export default App;
