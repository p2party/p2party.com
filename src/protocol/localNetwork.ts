import { NATIVE_BUILD, nativePlatform } from "../lib/nativeShell";

interface LocalNetworkPlugin {
  beginRoom(): Promise<{ denied: boolean }>;
  currentAccess(): Promise<{ denied: boolean }>;
  openSettings(): Promise<void>;
}

// Registered when an Android room first asks, and in the apps' bundle only.
// The promise holds the module, never the plugin: a Capacitor plugin answers
// every property, `then` included.
let core: Promise<typeof import("@capacitor/core")> | undefined;
const registered = async () => {
  if (!NATIVE_BUILD) throw new Error("The local network plugin is the apps'");
  core ??= import("@capacitor/core");
  const { registerPlugin } = await core;
  return { plugin: registerPlugin<LocalNetworkPlugin>("RoomLocalNetwork") };
};
const plugin: LocalNetworkPlugin = {
  beginRoom: async () => (await registered()).plugin.beginRoom(),
  currentAccess: async () => (await registered()).plugin.currentAccess(),
  openSettings: async () => (await registered()).plugin.openSettings(),
};

export function createLocalNetworkAccess(
  platform: () => string,
  native: LocalNetworkPlugin,
) {
  let denied = false;
  let inFlight: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const report = ({ denied: newValue }: { denied: boolean }) => {
    if (denied === newValue) return;
    denied = newValue;
    for (const listener of listeners) listener();
  };

  return {
    denied: () => denied,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async beginRoom() {
      if (platform() !== "android") return;
      inFlight ??= native
        .beginRoom()
        .then(report)
        .finally(() => {
          inFlight = undefined;
        });
      await inFlight;
    },
    async refresh() {
      if (platform() !== "android") return;
      if (inFlight) await inFlight;
      else report(await native.currentAccess());
    },
    openSettings: () => native.openSettings(),
  };
}

export const localNetwork = createLocalNetworkAccess(nativePlatform, plugin);
