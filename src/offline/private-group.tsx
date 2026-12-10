import { installRoomByteEncoding } from "../lib/roomByteEncoding";
import "../lib/roomEnvironment";
import { createRoot } from "react-dom/client";

import PeerRoom from "../components/PeerRoom";
import { ConnectionReport } from "../components/VolunteerControls";
import { RoomSidebar, RoomToolbar } from "../components/room/RoomMenu";
import RoomPage from "../components/room/RoomPage";
import { SidebarLayout } from "../components/sidebar-layout";
import { useVisualViewport } from "../hooks/useVisualViewport";
import {
  closePeerRoom,
  openPeerRoom,
  usePeerRoomEntry,
  usePeerRoomShown,
} from "../lib/peerRoom";
import { isPrivateGroupInviteFragment } from "@p2party/rooms";
import { membersRoomMenu } from "../lib/roomMenu";

// An invitation opened with this file is read once and leaves the address.
installRoomByteEncoding();
if (isPrivateGroupInviteFragment(location.hash)) {
  openPeerRoom({ kind: "join", fragment: location.hash });
  history.replaceState(null, "", location.href.split("#")[0]);
}

/** The open room, in the room page's frame. */
function Room({ id }: { id: number }) {
  const shown = usePeerRoomShown();
  const menu = membersRoomMenu(shown);
  return (
    <SidebarLayout
      navbar={<RoomToolbar menu={menu} />}
      sidebar={
        <RoomSidebar menu={menu} footer={<ConnectionReport copyOnly />} />
      }
    >
      {shown && <RoomPage key={id} view={shown.view} />}
    </SidebarLayout>
  );
}

/**
 * The saved client: the room page in one file, for rooms whose invitations
 * travel by hand. It contacts no server.
 */
export default function SavedGroup() {
  useVisualViewport();
  const { request } = usePeerRoomEntry();
  if (!request)
    return (
      <div className='site-frame'>
        <header className='site-header'>
          <div className='site-bar'>
            <span className='site-brand'>p2party</span>
          </div>
        </header>
        <main className='mx-auto w-full max-w-2xl px-6 py-12'>
          <h1 className='text-4xl font-black tracking-tight'>Offline rooms</h1>
          <p className='my-5'>
            Host a room or join with a room code. Anyone can use a copy of this
            file without visiting p2party.com.
          </p>
          <p className='my-5 text-sm'>
            No internet is needed, but both devices must share a Wi-Fi network
            or hotspot that allows them to connect directly. QR codes carry the
            room invitation; messages travel over that local network.
          </p>
          <div className='flex flex-wrap items-center gap-5'>
            <button
              type='button'
              className='ex-button'
              onClick={() => openPeerRoom({ kind: "create" })}
            >
              Host a room
            </button>
            <button
              type='button'
              className='vol-secondary'
              onClick={() => openPeerRoom({ kind: "join", fragment: "" })}
            >
              Join with a room code
            </button>
          </div>
          <p className='vol-note mt-5'>
            Share room codes and replies privately.
          </p>
        </main>
      </div>
    );
  return (
    <>
      <PeerRoom
        key={request.id}
        request={request}
        offline
        onClose={closePeerRoom}
      />
      <Room id={request.id} />
    </>
  );
}

createRoot(document.getElementById("group")!).render(<SavedGroup />);
