import { lazy, Suspense, useSyncExternalStore } from "react";
import {
  installOffer,
  subscribeToInstall,
  type InstallOffer,
} from "../lib/appInstall";

// Most visits are offered nothing, so the bar's code is fetched only for the
// ones that are. The entry carries just this.
const InstallBar = lazy(() => import("./InstallBar"));

// Whether to offer is decided in the browser, so the static page has none.
const noOffer = (): InstallOffer => "none";

/**
 * The offer to put the site on a phone's or tablet's home screen, shown above
 * the page's foot until it is taken, turned down for a month, or no longer
 * needed because the site is running as an app.
 */
export function InstallBanner() {
  const offer = useSyncExternalStore(subscribeToInstall, installOffer, noOffer);
  if (offer === "none") return null;
  return (
    <Suspense fallback={null}>
      <InstallBar offer={offer} />
    </Suspense>
  );
}
