import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
} from "react-router";

import { localNetwork } from "../../protocol/localNetwork";
import { SidebarLayout } from "../sidebar-layout";
import { SiteHeader, SiteSections } from "../SiteHeader";

import { useMembersRoom } from "../../hooks/useMembersRoom";
import { usePeerRoomShown } from "../../lib/peerRoom";
import { membersRoomMenu, NO_ROOM, type RoomTools } from "../../lib/roomMenu";
import {
  identityAction,
  routeOf,
  type IdentityAction,
} from "../../pages/routeTable";
import { prefetchCryptoModule } from "../../protocol/wasm";
import { loadGroup } from "../../lib/openPrivateGroup";

import SettingsAlert from "../alerts/SettingsAlert";

// The chrome is not lazy: it renders on every room route, so splitting it only
// added a request, and a lazy component cannot be prerendered -- renderToString
// gives up on a suspending boundary and emits nothing, which is what left a
// room invite opening on an empty frame.
import NavBar from "../Nav";
import SideBar from "../Side";
import {
  IdentityBackupAlert,
  RestoreIdentityAlert,
} from "../alerts/DeferredIdentityAlerts";

/** What the room's layout has decided for the page inside it. */
interface RoomLayoutContext {
  /** The room this tab holds, shown on the room page. */
  membersRoom: ReturnType<typeof useMembersRoom>;
}

/**
 * The layout's decisions, for the page it frames. The page and its layout
 * always load together, so the page takes what the layout already worked out
 * instead of working it out again.
 */
// The layout and the hook that reads it share this module on purpose.
// eslint-disable-next-line react-refresh/only-export-components
export const useRoomLayout = () => useOutletContext<RoomLayoutContext>();

function ChatLayout() {
  const location = useLocation();
  const path = routeOf(location.pathname);
  const navigate = useNavigate();
  const membersRoom = useMembersRoom();
  const shown = usePeerRoomShown();
  const menu = membersRoom ? membersRoomMenu(shown) : NO_ROOM;
  const [dialog, setDialog] = useState<IdentityAction | "settings" | null>(
    null,
  );
  const linkedIdentity = identityAction(location.hash);
  const identity = linkedIdentity ?? (dialog === "settings" ? null : dialog);
  const tools: RoomTools = {
    settings: () => setDialog("settings"),
    identity: setDialog,
  };

  // A room page is where rooms are made and joined. Once it has settled,
  // fetch the cryptography module, so the first handshake does not wait for
  // it, and the room's code. Every visit fetches that code, so until Join
  // the files asked of the website do not tell whether a room link was
  // opened.
  useEffect(() => {
    const prefetch = () => {
      prefetchCryptoModule();
      void loadGroup().catch(() => {});
    };
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(prefetch, { timeout: 3000 });
      return () => window.cancelIdleCallback(idle);
    }
    const timer = window.setTimeout(prefetch, 1000);
    return () => window.clearTimeout(timer);
  }, []);

  const localNetworkDenied = useSyncExternalStore(
    localNetwork.subscribe,
    localNetwork.denied,
    () => false,
  );
  useEffect(() => {
    const readOnReturn = () => {
      if (document.visibilityState === "visible")
        void localNetwork.refresh().catch(console.error);
    };
    document.addEventListener("visibilitychange", readOnReturn);
    return () => document.removeEventListener("visibilitychange", readOnReturn);
  }, []);

  function closeIdentity() {
    setDialog(null);
    if (linkedIdentity)
      void navigate(
        { pathname: location.pathname, search: location.search },
        { replace: true },
      );
  }
  return (
    <SidebarLayout
      header={(roomMenu) => (
        <SiteHeader path={path} inRoom roomMenu={roomMenu} />
      )}
      drawerLinks={(close) => <SiteSections path={path} onNavigate={close} />}
      navbar={<NavBar menu={menu} tools={tools} />}
      sidebar={<SideBar menu={menu} tools={tools} />}
    >
      {localNetworkDenied && (
        <aside role='status' className='p-3 text-sm'>
          Nearby devices permission is off. Peers on this Wi-Fi may be
          unreachable. P2Party will still try internet routes.{" "}
          <button
            className='underline'
            onClick={() =>
              void localNetwork.openSettings().catch(console.error)
            }
          >
            Manage app permissions
          </button>
        </aside>
      )}
      <Outlet context={{ membersRoom } satisfies RoomLayoutContext} />

      {/* One host outside the menus; unmounting clears recovery phrases. */}
      {identity === "backup" && (
        <IdentityBackupAlert isOpen setIsOpen={closeIdentity} />
      )}
      {identity === "restore" && (
        <RestoreIdentityAlert isOpen setIsOpen={closeIdentity} />
      )}
      <SettingsAlert
        isOpen={dialog === "settings"}
        setIsOpen={(open) => {
          if (!open) setDialog(null);
        }}
      />
    </SidebarLayout>
  );
}

export default ChatLayout;
