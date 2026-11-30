import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;
const client = () => true;
const server = () => false;

/** Static HTML and the first client render agree before browser-only actions become available. */
export const useHydrated = () =>
  useSyncExternalStore(subscribe, client, server);
