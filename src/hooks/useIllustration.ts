import {
  useEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

const preference = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (notify: () => void) => {
  const media = window.matchMedia(preference);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
export const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(preference).matches,
    () => true,
  );

export function useVisibleIllustration(element: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    let onScreen = false;
    const refresh = () => setVisible(onScreen && !document.hidden);
    const observer = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.intersectionRatio >= 0.2;
        refresh();
      },
      { threshold: 0.2 },
    );
    observer.observe(element.current);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [element]);
  return visible;
}
