import { useEffect, useRef, useSyncExternalStore, FC } from "react";
import {
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
} from "react-router";

import { localNetwork } from "../../protocol/localNetwork";
import p2party from "../../protocol/sdk";
import { SidebarLayout } from "../sidebar-layout";
import { SiteHeader, SiteSections } from "../SiteHeader";

import { useJoinRoom } from "../../hooks/useJoinRoom";
import { useRoom } from "../../hooks/useRoom";
import { Provider } from "react-redux";
import { RoomInviteProvider, useRoomInvite } from "../../hooks/useRoomInvite";
import { useRoomMenu } from "../../hooks/useRoomMenu";
import { useMembersRoom } from "../../hooks/useMembersRoom";
import { watchJoinedRoom } from "../../protocol/roomAccess";
import {
  localRoomPath,
  rememberLocalRoom,
  replaceInvitationOnceSaved,
} from "../../protocol/localRoomAddress";
import { advanceAutoConnectAttempt } from "../../lib/autoConnectGate";
import { prefetchCryptoModule } from "../../protocol/wasm";
import { loadGroup } from "../../lib/openPrivateGroup";
import {
  refreshSavedRoomCount,
  writeSavedRoomCount,
} from "../../lib/savedRoomCount";

import type { PropsWithChildren } from "react";

// The chrome is not lazy: it renders on every room route, so splitting it only
// added a request, and a lazy component cannot be prerendered -- renderToString
// gives up on a suspending boundary and emits nothing, which is what left a
// room invite opening on an empty frame.
import NavBar from "../Nav";
import SideBar from "../Side";
// The join dialog and the invitation problem are small and decide what an
// invitation opens on, so they come with the layout rather than a round trip
// after it.
import {
  IdentityBackupAlert,
  RestoreIdentityAlert,
} from "../alerts/DeferredIdentityAlerts";
import ConnectAlert from "../alerts/ConnectAlert";
import InvitationProblem from "../room/InvitationProblem";

/** What the room's layout has decided for the page inside it. */
interface RoomLayoutContext {
  /** The page shows a room kept by its members, not one the address names. */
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

const ChatLayout: FC<PropsWithChildren> = () => {
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, "");
  const {
    signalingServerConnectionState,
    connect,
    disconnectFromSignalingServer,
    identityBackupIsAvailable,
    roomUrl,
    roomInviteProblem,
    roomActive,
    roomId,
  } = useRoom({ subscribeToMessages: false });
  const roomInvite = useRoomInvite();
  const navigate = useNavigate();
  const membersRoom = useMembersRoom();
  const menu = useRoomMenu(!!membersRoom);

  // A room page is where rooms are made and joined. Once it has settled,
  // fetch the cryptography module, so the first handshake does not wait for
  // it, and the code of a room kept by its members. Every visit fetches that
  // code, so until Join the files asked of the website do not tell whether
  // a room link was opened. After Join each kind of room fetches code the
  // other does not, as the privacy policy says.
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

  // The landing page shows how many rooms are saved without loading the SDK
  // (src/lib/savedRoomCount.ts). This page has it loaded: count them as it
  // opens and once a room it opens has had time to be saved. Never after a
  // teardown: a purge may just have deleted the database the count reads.
  useEffect(() => {
    if (roomId) void refreshSavedRoomCount(p2party.getAllExistingRooms);
  }, [roomId]);

  const invitation =
    roomInvite.kind === "valid" && roomInvite.address === "invitation"
      ? roomInvite
      : undefined;
  const invitationUrl = invitation?.roomUrl;
  const invitationPolicy = invitation?.policy;
  const invitationFields = invitation?.specifiedPolicy;
  // Once an invitation's room is saved on this device, the address stops
  // carrying the capability: it becomes this room's local address, by
  // replacing the history entry rather than adding one, so neither the
  // address bar nor the tab's history keeps the invitation. Until the room is
  // saved -- the server not reached yet -- the address keeps the invitation,
  // so a reload or a bookmark joins from it again (replaceInvitationOnceSaved
  // says which signal means saved). Copy, Share and the QR code still give the
  // invitation link.
  useEffect(() => {
    if (!invitationUrl || !invitationPolicy || !invitationFields) return;

    return replaceInvitationOnceSaved({
      roomUrl: invitationUrl,
      roomId,
      savedRooms: () => p2party.getAllExistingRooms(),
      replace: (count) => {
        writeSavedRoomCount(count);
        const localId = rememberLocalRoom(
          invitationUrl,
          invitationPolicy,
          invitationFields,
        );
        void navigate(localRoomPath(localId), { replace: true });
      },
    });
  }, [navigate, roomId, invitationUrl, invitationPolicy, invitationFields]);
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
  const isConnected = signalingServerConnectionState.isConnected;
  const isEstablishingConnection =
    signalingServerConnectionState.isEstablishingConnection;

  // Shared with the room view, which raises this dialog again after a PIN
  // failure; both flags outlive a reload so an answered question is not
  // re-asked. The dialog opens only when joining needs an answer: a PIN this
  // tab does not hold, or a server this browser was never told about.
  const {
    isOpen: alertIsOpen,
    setIsOpen: setAlertIsOpen,
    wasDismissed: pressedCancelInConnect,
    setWasDismissed: setPressedCancelInConnect,
    pinRequired,
    hasPin,
    serverAcknowledged,
    needsAnswer,
  } = useJoinRoom();
  const autoConnectAttemptedRoomRef = useRef<string | null>(null);

  useEffect(() => {
    if (roomUrl && roomId && hasPin && !pressedCancelInConnect)
      return watchJoinedRoom(roomUrl);
  }, [roomUrl, roomId, hasPin, pressedCancelInConnect]);

  useEffect(() => {
    if (
      roomUrl &&
      !roomInviteProblem &&
      needsAnswer &&
      !pressedCancelInConnect &&
      !alertIsOpen
    ) {
      setAlertIsOpen(true);
    }

    const admission = advanceAutoConnectAttempt({
      roomUrl,
      hasInviteProblem: roomInviteProblem !== undefined,
      pinRequired,
      hasPin,
      serverAcknowledged,
      pressedCancelInConnect,
      alertIsOpen,
      isConnected,
      isEstablishingConnection,
      roomHeld: roomActive,
      attemptedRoomUrl: autoConnectAttemptedRoomRef.current,
    });
    autoConnectAttemptedRoomRef.current = admission.attemptedRoomUrl;
    if (roomUrl && admission.shouldConnect) {
      void connect(roomUrl).catch(() => {
        autoConnectAttemptedRoomRef.current = null;
        setAlertIsOpen(true);
      });
    }
  }, [
    alertIsOpen,
    pressedCancelInConnect,
    roomUrl,
    isConnected,
    isEstablishingConnection,
    roomActive,
    connect,
    hasPin,
    pinRequired,
    serverAcknowledged,
    needsAnswer,
    roomInviteProblem,
    setAlertIsOpen,
  ]);

  useEffect(() => {
    // The SDK's heartbeat and reconnect controller own focus, visibility,
    // pageshow and online recovery, including terminal refusal and backoff.
    // A second UI wake handler would bypass those decisions with connect().
    window.addEventListener("beforeunload", disconnectFromSignalingServer);
    return () => {
      window.removeEventListener("beforeunload", disconnectFromSignalingServer);
    };
  }, [disconnectFromSignalingServer]);

  function closeIdentity(open: React.SetStateAction<boolean>) {
    if (!open)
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
      navbar={<NavBar menu={menu} />}
      sidebar={<SideBar menu={menu} />}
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
      {roomInviteProblem && !membersRoom ? (
        <InvitationProblem problem={roomInviteProblem} />
      ) : (
        <Outlet context={{ membersRoom } satisfies RoomLayoutContext} />
      )}

      {path === "/rooms" &&
        identityBackupIsAvailable() &&
        (location.hash === "#chat-identity" ||
          location.hash === "#restore-room-identity") &&
        (location.hash === "#chat-identity" ? (
          <IdentityBackupAlert isOpen setIsOpen={closeIdentity} />
        ) : (
          <RestoreIdentityAlert isOpen setIsOpen={closeIdentity} />
        ))}
      {roomUrl && alertIsOpen && !roomInviteProblem && (
        <ConnectAlert
          key={roomUrl}
          roomUrl={roomUrl}
          isOpen={alertIsOpen}
          setIsOpen={setAlertIsOpen}
          setPressedCancel={setPressedCancelInConnect}
        />
      )}
    </SidebarLayout>
  );
};

export default function RoomLayout() {
  return (
    <Provider store={p2party.store}>
      <RoomInviteProvider>
        <ChatLayout />
      </RoomInviteProvider>
    </Provider>
  );
}
