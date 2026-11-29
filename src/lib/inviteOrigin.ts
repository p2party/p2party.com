import { resolveInviteOrigin } from "./resolveInviteOrigin";
export { PUBLIC_ORIGIN, resolveInviteOrigin } from "./resolveInviteOrigin";

// Vite replaces `import.meta.env.VITE_INVITE_ORIGIN` when it builds; bundles
// made without Vite (the standalone UI fixtures in e2e/) have no
// import.meta.env at all, and get the public origin.
export const INVITE_ORIGIN = resolveInviteOrigin(
  typeof import.meta.env === "undefined"
    ? undefined
    : (import.meta.env.VITE_INVITE_ORIGIN as string | undefined),
);
