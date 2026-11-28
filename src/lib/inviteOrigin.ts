/**
 * The origin every invitation link is built from.
 *
 * Copy, Share and the QR code used to take the page's own origin, so the
 * Android app shared https://localhost/r#v1.<capability> and the iOS app
 * capacitor://localhost/r#…: links that open whatever answers for localhost
 * on the recipient's device, which can read the capability. An invitation
 * names the public site, always.
 *
 * Local development and the end-to-end harness point links at their own
 * server with one build-time variable, VITE_INVITE_ORIGIN (for example
 * `VITE_INVITE_ORIGIN=http://127.0.0.1:5840 npm run build`). It is read when
 * the bundle is built, not from the page, and only its origin is used.
 */
export const PUBLIC_ORIGIN = "https://p2party.com";

export const resolveInviteOrigin = (configured: string | undefined): string => {
  if (configured === undefined || configured.trim() === "")
    return PUBLIC_ORIGIN;
  const url = new URL(configured.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("VITE_INVITE_ORIGIN must be an http(s) origin");
  return url.origin;
};

// Vite replaces `import.meta.env.VITE_INVITE_ORIGIN` when it builds; bundles
// made without Vite (the standalone UI fixtures in e2e/) have no
// import.meta.env at all, and get the public origin.
export const INVITE_ORIGIN = resolveInviteOrigin(
  typeof import.meta.env === "undefined"
    ? undefined
    : (import.meta.env.VITE_INVITE_ORIGIN as string | undefined),
);
