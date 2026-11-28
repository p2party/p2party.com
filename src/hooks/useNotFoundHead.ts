import { useEffect } from "react";

/**
 * Make the document's head say "not found" while a not-found view is shown.
 *
 * The host serves an unknown address with the landing page's bytes, whose
 * head names https://p2party.com/ as canonical and asks to be indexed. A
 * not-found view keeps neither: the page is not that URL, and has nothing to
 * index. Everything is put back when the view goes away, so following a link
 * from it does not leave the next page unindexable.
 *
 * Pass `null` when the view is not a not-found view; the hook then does
 * nothing, which lets a page call it unconditionally.
 */
export function useNotFoundHead(title: string | null) {
  useEffect(() => {
    if (title === null) return;
    const previousTitle = document.title;
    document.title = title;

    const identity = [
      ...document.head.querySelectorAll(
        'link[rel="canonical"], meta[property="og:url"]',
      ),
    ];
    for (const element of identity) element.remove();

    const existing = document.head.querySelector<HTMLMetaElement>(
      'meta[name="robots"]',
    );
    const robots = existing ?? document.createElement("meta");
    const previousRobots = existing?.content;
    robots.name = "robots";
    robots.content = "noindex";
    if (!existing) document.head.append(robots);

    return () => {
      document.title = previousTitle;
      document.head.append(...identity);
      if (existing && previousRobots !== undefined)
        existing.content = previousRobots;
      else robots.remove();
    };
  }, [title]);
}
