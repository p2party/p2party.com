import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

/** Keep the same playing elements in place as the call fills or leaves the viewport. */
export function useCallFullscreen(
  active: boolean,
  stage: RefObject<HTMLElement | null>,
  control: RefObject<HTMLButtonElement | null>,
) {
  const [expanded, setExpanded] = useState(false);
  const requested = useRef(false);
  const openRequest = useRef(0);
  if (!active && expanded) setExpanded(false);
  const close = useCallback(() => {
    ++openRequest.current;
    setExpanded(false);
    if (
      requested.current &&
      document.fullscreenElement === document.documentElement
    )
      void document.exitFullscreen().catch(() => {});
    requested.current = false;
    control.current?.focus({ preventScroll: true });
  }, [control]);
  const open = () => {
    control.current?.focus({ preventScroll: true });
    setExpanded(true);
    // iPhone Safari can fill the visual viewport even without element fullscreen.
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      requested.current = true;
      const request = ++openRequest.current;
      void document.documentElement.requestFullscreen().then(
        () => {
          // A fast Minimize or Escape can precede the browser's fullscreen event.
          if (
            !requested.current &&
            document.fullscreenElement === document.documentElement
          )
            void document.exitFullscreen().catch(() => {});
        },
        () => {
          if (openRequest.current === request) requested.current = false;
        },
      );
    }
  };
  useEffect(() => {
    if (!expanded) return;
    const change = () => {
      if (requested.current && !document.fullscreenElement) close();
    };
    const keyboard = (event: KeyboardEvent) => {
      const root = stage.current;
      if (
        !root ||
        event.defaultPrevented ||
        !root.contains(document.activeElement)
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if (event.key !== "Tab") return;
      const available = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled),[tabindex="0"]',
        ),
      ).filter((el) => el.getClientRects().length && !el.closest("[inert]"));
      const target =
        event.shiftKey && document.activeElement === available[0]
          ? available.at(-1)
          : !event.shiftKey && document.activeElement === available.at(-1)
            ? available[0]
            : undefined;
      if (target) {
        event.preventDefault();
        target.focus();
      }
    };
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", keyboard);
      if (
        requested.current &&
        document.fullscreenElement === document.documentElement
      )
        void document.exitFullscreen().catch(() => {});
      requested.current = false;
    };
  }, [expanded, close, stage]);
  return { expanded, open, close };
}
