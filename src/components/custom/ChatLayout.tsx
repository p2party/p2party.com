import { useEffect, useRef, useSyncExternalStore, FC, lazy } from "react";
import { Outlet } from "react-router";

import { localNetwork } from "../../protocol/localNetwork";
import { SidebarLayout } from "../sidebar-layout";

import { useJoinRoom } from "../../hooks/useJoinRoom";
import { useRoom } from "../../hooks/useRoom";
import { advanceAutoConnectAttempt } from "../../lib/autoConnectGate";

import type { PropsWithChildren } from "react";

// The chrome is not lazy: it renders on every room route, so splitting it only
// added a request, and a lazy component cannot be prerendered -- renderToString
// gives up on a suspending boundary and emits nothing, which is what left a
// room invite opening on an empty frame.
import NavBar from "../Nav";
import SideBar from "../Side";
const ConnectAlert = lazy(() => import("../alerts/ConnectAlert"));

const ChatLayout: FC<PropsWithChildren> = () => {
  const {
    signalingServerConnectionState,
    connect,
    disconnectFromSignalingServer,
    roomUrl,
    roomInviteError,
  } = useRoom({ subscribeToMessages: false });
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
      roomInviteError.length === 0 &&
      needsAnswer &&
      !pressedCancelInConnect &&
      !alertIsOpen
    ) {
      setAlertIsOpen(true);
    }

    const admission = advanceAutoConnectAttempt({
      roomUrl,
      roomInviteErrorLength: roomInviteError.length,
      pinRequired,
      hasPin,
      serverAcknowledged,
      pressedCancelInConnect,
      alertIsOpen,
      isConnected,
      isEstablishingConnection,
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
    connect,
    hasPin,
    pinRequired,
    serverAcknowledged,
    needsAnswer,
    roomInviteError,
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
      {roomInviteError.length > 0 ? (
        <main className='flex min-h-0 flex-1 items-center justify-center p-6'>
          <div
            role='alert'
            className='shadow-brutal max-w-xl border-2 border-red-700 bg-red-50 p-5 font-mono text-sm text-red-900 dark:bg-red-950/40 dark:text-red-100'
          >
            <p className='font-black uppercase'>Invalid room invitation</p>
            <p className='mt-2'>{roomInviteError}</p>
            <p className='mt-3 text-xs opacity-80'>
              Nothing was connected and no replacement room was generated.
            </p>
          </div>
        </main>
      ) : (
        <Outlet />
      )}

      {roomUrl && roomInviteError.length === 0 && (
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
