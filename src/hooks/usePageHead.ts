import { useEffect, useRef } from "react";
import { isRoomPath } from "../pages/routeTable";
import { pageTitle } from "../lib/roomUnread";

interface HeadTag {
  tag: "title" | "link" | "meta";
  text?: string;
  attrs?: [string, string][];
}
interface PageHead {
  set: HeadTag[];
  structured?: object;
}

let heads: Promise<Record<string, PageHead>> | undefined;

/** Apply the same fields the prerenderer put in this page's HTML on a direct visit. */
function applyHead(head: PageHead, path: string) {
  const doc = document.head;
  // A 404 has no canonical. An ordinary page has no article or site schema.
  doc
    .querySelectorAll(
      'link[rel="canonical"], meta[property="og:url"], script[type="application/ld+json"]',
    )
    .forEach((node) => node.remove());
  for (const { tag, text, attrs } of head.set) {
    if (tag === "title") {
      // Room components own the live connection title.
      if (!isRoomPath(path) && text) pageTitle(text);
      continue;
    }
    if (!attrs?.length) continue;
    const [key, value] = attrs[0];
    const node =
      doc.querySelector(`${tag}[${key}="${CSS.escape(value)}"]`) ??
      document.createElement(tag);
    for (const [name, content] of attrs) node.setAttribute(name, content);
    if (!node.isConnected) doc.append(node);
  }
  if (head.structured) {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(head.structured);
    doc.append(script);
  }
}

export function usePageHead(path: string) {
  const previous = useRef(path);
  useEffect(() => {
    if (path === previous.current) return;
    previous.current = path;
    const href = document.querySelector<HTMLMetaElement>(
      'meta[name="p2party-page-heads"]',
    )?.content;
    if (!href) return;
    let active = true;
    heads ??= fetch(href)
      .then((response) => {
        if (!response.ok) throw new Error("Page metadata unavailable");
        return response.json() as Promise<Record<string, PageHead>>;
      })
      .catch((error: unknown) => {
        heads = undefined;
        throw error;
      });
    void heads
      .then((pages) => {
        if (active) applyHead(pages[path] ?? pages["*"], path);
      })
      .catch(() => {
        /* Keep navigation usable while offline. */
      });
    return () => {
      active = false;
    };
  }, [path]);
}
