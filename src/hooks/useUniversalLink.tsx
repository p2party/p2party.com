import { useEffect } from "react";
import { useNavigate } from "react-router";
import { NATIVE_BUILD } from "../lib/nativeShell";

import type { URLOpenListenerEvent } from "@capacitor/app";

export const UniversalLinkProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const navigate = useNavigate();

  useEffect(() => {
    // Universal links reach only the apps; the web bundle loads no Capacitor.
    if (!NATIVE_BUILD) return;
    let active = true;
    let receivedWarmLink = false;

    const routing = import("../protocol/universalLink");
    const navigateToInvite = (value: string) => {
      void routing
        .then(({ resolveUniversalLinkTarget }) => {
          const target = resolveUniversalLinkTarget(value);
          if (active && target) navigate(target, { replace: true });
        })
        .catch(() => {
          /* Never log invitation material. */
        });
    };
    const handleUrlOpen = ({ url }: URLOpenListenerEvent) => {
      receivedWarmLink = true;
      navigateToInvite(url);
    };

    // The module, not the plugin: a Capacitor plugin answers every property,
    // `then` included, so a promise must never resolve to one.
    const app = import("@capacitor/app");
    const listener = app.then(({ App }) =>
      App.addListener("appUrlOpen", handleUrlOpen),
    );
    void app
      .then(({ App }) => App.getLaunchUrl())
      .then((launch) => {
        if (!receivedWarmLink && launch?.url) navigateToInvite(launch.url);
      })
      .catch(() => {
        // A browser build can lack a native launch URL. Do not log invitation
        // material while treating that expected state as "no launch link".
      });

    return () => {
      active = false;
      void listener.then((handle) => handle.remove());
    };
  }, [navigate]);

  return children;
};
