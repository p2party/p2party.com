import React, { forwardRef, useEffect, useState } from "react";
import { Link as RouterLink } from "react-router";
import { documentHref } from "../lib/nativeShell";
import { externalLinkAttributes } from "../lib/externalLink";
import { linkPath, prefetchRoute } from "../lib/routePrefetch";

/**
 * Catalyst ships this as a plain `<a>` with a TODO to wire it to the router.
 * The TODO was never done, so every in-app link was a full document load: the
 * browser tore down the app, re-fetched index.html, and React booted from
 * scratch. Since index.html is the prerendered landing page, clicking a saved
 * room meant watching the homepage hero paint before the chat appeared.
 *
 * Anything with a scheme, a protocol-relative prefix, a `mailto:`, an explicit
 * `target`, or a download stays a real anchor -- those are genuinely leaving
 * the app, and handing them to the router would break them. The signer and
 * public history download have independent documents and script policies.
 */
const needsDocument = (href: string, target?: string, download?: unknown) =>
  target !== undefined ||
  download !== undefined ||
  /^[a-z][a-z0-9+.-]*:/iu.test(href) ||
  href.startsWith("//") ||
  /^\/wallet\/?(?:[?#]|$)/u.test(href) ||
  href.startsWith("/wallet/snapshot/");

/**
 * The data-hover, data-focus and data-active attributes the Catalyst styles
 * select on (`data-hover:bg-…`), set as Headless UI's DataInteractive set
 * them: hover from a mouse or pen, never a touch; focus when the browser shows
 * a focus ring; active while pressed. Written here so that every page's links
 * do not load Headless UI and its positioning and accessibility libraries.
 */
const useInteraction = (
  props: Pick<
    React.ComponentPropsWithoutRef<"a">,
    "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur"
  >,
) => {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!active) return;
    const release = () => setActive(false);
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", release);
    return () => {
      document.removeEventListener("pointerup", release);
      document.removeEventListener("pointercancel", release);
    };
  }, [active]);
  const flag = (on: boolean) => (on ? "" : undefined);
  return {
    "data-hover": flag(hover),
    "data-focus": flag(focus),
    "data-active": flag(active),
    onPointerEnter: (event: React.PointerEvent<HTMLAnchorElement>) => {
      if (event.pointerType !== "touch") setHover(true);
      props.onPointerEnter?.(event);
    },
    onPointerLeave: (event: React.PointerEvent<HTMLAnchorElement>) => {
      setHover(false);
      props.onPointerLeave?.(event);
    },
    onPointerDown: (event: React.PointerEvent<HTMLAnchorElement>) => {
      setActive(true);
      props.onPointerDown?.(event);
    },
    onFocus: (event: React.FocusEvent<HTMLAnchorElement>) => {
      setFocus(event.currentTarget.matches(":focus-visible"));
      props.onFocus?.(event);
    },
    onBlur: (event: React.FocusEvent<HTMLAnchorElement>) => {
      setFocus(false);
      props.onBlur?.(event);
    },
  };
};

export const Link = forwardRef(function Link(
  props: { href: string } & React.ComponentPropsWithoutRef<"a">,
  ref: React.ForwardedRef<HTMLAnchorElement>,
) {
  const { href: requested, target, download, ...rest } = props;
  const href = documentHref(requested);
  const document_ = needsDocument(href, target, download);

  // Pointing at, focusing or touching a link within the app fetches its
  // route's code, so the click finds it already here.
  const intent = () => {
    if (document_) return;
    const path = linkPath(href);
    if (path !== null) prefetchRoute(path);
  };
  const interaction = useInteraction({
    ...rest,
    onPointerEnter: (event) => {
      intent();
      rest.onPointerEnter?.(event);
    },
    onFocus: (event) => {
      intent();
      rest.onFocus?.(event);
    },
  });

  if (document_)
    return (
      <a
        {...rest}
        {...interaction}
        href={href}
        target={target}
        {...externalLinkAttributes(href, rest.rel)}
        download={download}
        ref={ref}
      />
    );

  return (
    <RouterLink
      {...rest}
      {...interaction}
      onTouchStart={(event) => {
        intent();
        rest.onTouchStart?.(event);
      }}
      to={href}
      ref={ref}
    />
  );
});
