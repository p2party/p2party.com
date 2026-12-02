import { useHydrated } from "../hooks/useHydrated";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "./link";
import { documentHref } from "../lib/nativeShell";
import { openVolunteerSettings } from "../lib/openVolunteerSettings";
import {
  forgetSharedWalletBalance,
  useSharedWalletBalance,
} from "../lib/sharedWalletBalance";

/** A length in CSS pixels from a custom property set in rem. */
const remProperty = (element: Element, name: string) =>
  parseFloat(getComputedStyle(element).getPropertyValue(name)) *
  parseFloat(getComputedStyle(document.documentElement).fontSize);

/**
 * Put the panel where the menu has always put it: below the button with its
 * right edge on the button's, `--anchor-gap` below it, and moved sideways if
 * needed to stay `--anchor-padding` inside the window; never wider or taller
 * than the window leaves room for (as Headless UI's `anchor="bottom end"`
 * placed it, with floating-ui's offset, shift and size).
 */
const placeBelowEnd = (button: HTMLElement, panel: HTMLElement) => {
  const gap = remProperty(panel, "--anchor-gap");
  const padding = remProperty(panel, "--anchor-padding");
  const viewport = document.documentElement;
  // floating-ui puts the panel on whole device pixels; so does this, or its
  // text would be drawn a fraction of a pixel off.
  const scale = window.devicePixelRatio || 1;
  const onPixel = (value: number) => Math.round(value * scale) / scale;
  const anchor = button.getBoundingClientRect();
  const top = onPixel(anchor.bottom + gap);
  panel.style.maxWidth = `${String(viewport.clientWidth - 2 * padding)}px`;
  panel.style.maxHeight = `${String(Math.ceil(viewport.clientHeight - top - padding))}px`;
  const width = panel.offsetWidth;
  const left = onPixel(
    Math.min(
      Math.max(anchor.right - width, padding),
      viewport.clientWidth - padding - width,
    ),
  );
  panel.style.top = `${String(top)}px`;
  panel.style.left = `${String(left)}px`;
};

export function AccountMenu({
  inRoom = false,
  current = false,
}: {
  inRoom?: boolean;
  current?: boolean;
}) {
  const hydrated = useHydrated();
  const balance = useSharedWalletBalance();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const newTab = inRoom ? { target: "_blank", rel: "noopener noreferrer" } : {};
  const close = () => panelRef.current?.hidePopover();

  // The panel is a popover: the browser keeps it above everything (so a
  // narrow room toolbar cannot clip it) and closes it on Escape or a click
  // outside. Its content is rendered while it is open, as it always was, and
  // before it shows, so the first frame is the finished panel in its place.
  useEffect(() => {
    const button = buttonRef.current;
    const panel = panelRef.current;
    if (button === null || panel === null) return;
    const toggle = (event: Event) => {
      const opening = (event as ToggleEvent).newState === "open";
      flushSync(() => setOpen(opening));
      if (opening) {
        // The menu has always drawn the button's focus ring while it is
        // open, however it was opened (Headless UI focused the button). A
        // button a click has just focused is focused again for the ring.
        if (!button.matches(":focus-visible")) {
          button.blur();
          button.focus({ focusVisible: true } as FocusOptions);
        }
        panel.style.display = "block";
        placeBelowEnd(button, panel);
        panel.style.removeProperty("display");
      }
    };
    const follow = () => {
      if (panel.matches(":popover-open")) placeBelowEnd(button, panel);
    };
    // Focus moving to anything outside the button and the panel closes it.
    const focusElsewhere = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (
        panel.matches(":popover-open") &&
        target !== null &&
        !button.contains(target) &&
        !panel.contains(target)
      )
        panel.hidePopover();
    };
    panel.addEventListener("beforetoggle", toggle);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    document.addEventListener("focusin", focusElsewhere);
    return () => {
      panel.removeEventListener("beforetoggle", toggle);
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
      document.removeEventListener("focusin", focusElsewhere);
    };
  }, []);

  return (
    <div className='account-nav'>
      <button
        disabled={!hydrated}
        ref={buttonRef}
        type='button'
        className='account-button'
        popoverTarget={panelId}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        Account <span aria-hidden='true'>▾</span>
      </button>
      <div
        ref={panelRef}
        id={panelId}
        popover='auto'
        tabIndex={-1}
        className='account-panel'
        aria-label='Account options'
      >
        {open && (
          <>
            <h2>Testnet wallet</h2>
            <p>
              Test units with no value.{" "}
              <Link
                href='/token/'
                className='inline! min-h-0! p-0!'
                {...newTab}
                onClick={() => close()}
              >
                What is P2PARTY?
                {inRoom && <span className='sr-only'> in a new tab</span>}
              </Link>
            </p>
            {balance ? (
              <div className='account-balance'>
                <p>Last shared balance</p>
                <strong>{balance.amount} P2PARTY</strong>
                <p>At ledger height {balance.height} · This tab only</p>
              </div>
            ) : null}
            <Link
              className='account-action'
              href='/wallet/'
              aria-current={current ? "page" : undefined}
              {...newTab}
              onClick={() => close()}
            >
              Open wallet
              {inRoom && <span className='sr-only'> in a new tab</span>}
            </Link>
            <a
              href={documentHref("/wallet/#receive")}
              {...newTab}
              referrerPolicy='no-referrer'
              onClick={() => close()}
            >
              Receive P2PARTY
              {inRoom && <span className='sr-only'> in a new tab</span>}
            </a>
            {balance && (
              <button
                type='button'
                onClick={() => {
                  if (forgetSharedWalletBalance()) close();
                  else
                    setError(
                      "This browser could not forget the saved balance.",
                    );
                }}
              >
                Hide and forget balance
              </button>
            )}
            <div className='account-room'>
              <Link
                href='/rooms/#chat-identity'
                {...newTab}
                onClick={() => close()}
              >
                Create or back up account
              </Link>
              <Link
                href='/rooms/#restore-room-identity'
                {...newTab}
                onClick={() => close()}
              >
                Restore account
              </Link>
              <button
                type='button'
                onClick={() => {
                  close();
                  openVolunteerSettings();
                }}
              >
                Volunteer introductions
              </button>
            </div>
            {error && <p role='status'>{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
