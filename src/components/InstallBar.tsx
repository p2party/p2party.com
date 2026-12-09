import { lazy, Suspense, useState } from "react";
import { XMarkIcon } from "@heroicons/react/16/solid";
import { dismissInstall, promptInstall } from "../lib/appInstall";

import type { InstallOffer } from "../lib/appInstall";

const TITLE = "Install the p2party.com app";

const loadSteps = () => import("./InstallSteps");
const InstallSteps = lazy(loadSteps);

/**
 * The bar itself. Chrome's button installs the site; on iPhones and iPads,
 * where Safari has none, the bar opens a dialog that says which of Safari's
 * menus to use. The dialog's code is fetched when a finger or the keyboard
 * reaches the button, so it is ready by the time the button is pressed.
 */
export default function InstallBar({
  offer,
}: {
  offer: Exclude<InstallOffer, "none">;
}) {
  const [steps, setSteps] = useState(false);
  return (
    <aside className='install-banner' aria-label={TITLE}>
      <div className='install-banner-bar'>
        <img
          className='install-banner-icon'
          src='/apple-touch-icon.png'
          width={40}
          height={40}
          alt=''
        />
        <p className='install-banner-title'>{TITLE}</p>
        <button
          type='button'
          className='install-banner-action'
          onPointerEnter={offer === "ios" ? () => void loadSteps() : undefined}
          onFocus={offer === "ios" ? () => void loadSteps() : undefined}
          onClick={
            offer === "prompt"
              ? () => void promptInstall()
              : () => setSteps(true)
          }
        >
          {offer === "prompt" ? "Install" : "How to install"}
        </button>
        <button
          type='button'
          className='install-banner-dismiss'
          aria-label='Dismiss the install offer'
          onClick={dismissInstall}
        >
          <XMarkIcon aria-hidden='true' />
        </button>
      </div>
      {steps && (
        <Suspense fallback={null}>
          <InstallSteps title={TITLE} onClose={() => setSteps(false)} />
        </Suspense>
      )}
    </aside>
  );
}
