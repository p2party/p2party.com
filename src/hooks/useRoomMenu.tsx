import { SignalIcon, SignalSlashIcon } from "@heroicons/react/20/solid";

import QRCodeAlert from "../components/alerts/QRCodeAlert";
import { usePeerRoomShown } from "../lib/peerRoom";
import { membersRoomMenu, type RoomMenu } from "../lib/roomMenu";
import { peopleHere } from "../lib/roomPeople";
import { absoluteRoomInviteUrl } from "../protocol/roomAccess";
import { sharedRoomName } from "../protocol/roomUiKeys";
import { useRoom } from "./useRoom";

import type { RoomAction } from "../lib/roomView";

/** The menu of the room on the page, whichever kind it is. */
export function useRoomMenu(keptByMembers: boolean): RoomMenu {
  const {
    roomUrl,
    roomPolicy,
    peers,
    reachablePeers,
    connectingPeers,
    signalingServerConnectionState,
    connect,
    disconnectFromPeer,
  } = useRoom({ subscribeToMessages: false });
  const shown = usePeerRoomShown();

  if (keptByMembers) return membersRoomMenu(shown);
  if (!roomUrl) return { inRoom: false, keptByMembers };

  const online = signalingServerConnectionState.isConnected;
  const actions: RoomAction[] = [];
  if (online)
    actions.push({
      label: peers.length > 0 ? "Connect with new peers" : "Connect to peers",
      icon: SignalIcon,
      run: () => void connect(roomUrl),
    });
  if (peers.length > 0)
    actions.push({
      label: "Disconnect from peers",
      icon: SignalSlashIcon,
      run: () => {
        for (const peer of peers) void disconnectFromPeer(peer.peerId);
      },
    });
  const inviteUrl = absoluteRoomInviteUrl(roomUrl, roomPolicy);
  const named = !!sharedRoomName(roomUrl);
  return {
    inRoom: true,
    keptByMembers,
    people: {
      summary: peopleHere(reachablePeers.length, connectingPeers),
      // Peers still connecting are not counted: nothing reaches them yet.
      count: peers.length > 0 ? reachablePeers.length + 1 : 1,
      actions,
    },
    invite: {
      label: named ? "Invite to room" : "Show room QR code",
      shareUrl: named ? undefined : inviteUrl,
      alert: (isOpen, setIsOpen) => (
        <QRCodeAlert
          room={roomUrl}
          inviteUrl={inviteUrl}
          roomPolicy={roomPolicy}
          isOpen={isOpen}
          setIsOpen={setIsOpen}
        />
      ),
    },
  };
}
