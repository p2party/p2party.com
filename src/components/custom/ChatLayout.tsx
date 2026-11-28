import {
  useEffect,
  useRef,
  useSyncExternalStore,
  FC,
  lazy,
  Suspense,
} from "react";
import { Outlet, useLocation, useNavigate } from "react-router";

import { localNetwork } from "../../protocol/localNetwork";
import { SidebarLayout } from "../sidebar-layout";

import { useJoinRoom } from "../../hooks/useJoinRoom";
import { useRoom } from "../../hooks/useRoom";
import { useRoomInvite } from "../../hooks/useRoomInvite";
import {
  localRoomPath,
  rememberLocalRoom,
} from "../../protocol/localRoomAddress";
import { advanceAutoConnectAttempt } from "../../lib/autoConnectGate";

import type { PropsWithChildren } from "react";

// The chrome is not lazy: it renders on every room route, so splitting it only
// added a request, and a lazy component cannot be prerendered -- renderToString
// gives up on a suspending boundary and emits nothing, which is what left a
// room invite opening on an empty frame.
import NavBar from "../Nav";
import SideBar from "../Side";
import { SiteHeader } from "../SiteHeader";
const ConnectAlert = lazy(() => import("../alerts/ConnectAlert"));
const InvitationProblem = lazy(() => import("../room/InvitationProblem"));

const ChatLayout: FC<PropsWithChildren> = () => {
  const path = useLocation().pathname.replace(/\/+$/, "");
  const {
    signalingServerConnectionState,
    connect,
    disconnectFromSignalingServer,
    roomUrl,
    roomInviteProblem,
    roomActive,
  } = useRoom({ subscribeToMessages: false });
  const roomInvite = useRoomInvite();
  const navigate = useNavigate();

  // Once an invitation is accepted -- the room is being joined -- its address
  // stops carrying the capability: it becomes this room's local address, by
  // replacing the history entry rather than adding one, so neither the
  // address bar nor history keeps the invitation. Copy, Share and the QR code
  // still give the invitation link.
  useEffect(() => {
    if (
      roomInvite.kind !== "valid" ||
      roomInvite.address !== "invitation" ||
      !roomActive
    )
      return;
    const localId = rememberLocalRoom(
      roomInvite.roomUrl,
      roomInvite.policy,
      roomInvite.specifiedPolicy,
    );
    void navigate(localRoomPath(localId), { replace: true });
  }, [navigate, roomActive, roomInvite]);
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

  return (
    <SidebarLayout
      header={<SiteHeader path={path} inRoom />}
      navbar={<NavBar roomUrl={roomUrl ?? ""} />}
      sidebar={<SideBar />}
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
      {roomInviteProblem ? (
        <Suspense>
          <InvitationProblem problem={roomInviteProblem} />
        </Suspense>
      ) : (
        <Outlet />
      )}

      {roomUrl && !roomInviteProblem && (
        <ConnectAlert
          roomUrl={roomUrl}
          isOpen={alertIsOpen}
          setIsOpen={setAlertIsOpen}
          setPressedCancel={setPressedCancelInConnect}
        />
      )}
    </SidebarLayout>
  );
};

export default ChatLayout;
