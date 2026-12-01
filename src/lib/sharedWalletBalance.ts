import { useSyncExternalStore } from "react";
import {
  changedEvent,
  parseTotal,
  snapshot,
  type PublicWalletTotal,
} from "./walletTotal";
export {
  forgetSharedWalletBalance,
  type PublicWalletTotal,
} from "./walletTotal";

function subscribe(callback: () => void) {
  window.addEventListener(changedEvent, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(changedEvent, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useSharedWalletBalance(): PublicWalletTotal | null {
  return parseTotal(useSyncExternalStore(subscribe, snapshot, () => null));
}
