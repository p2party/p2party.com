import { useHydrated } from "./useHydrated";
import { useMemo, useState, useCallback } from "react";
import { shallowEqual, useSelector } from "react-redux";
import { useLocalStorage } from "usehooks-ts";
import {
  requiresDirectConsent,
  addressLookupPreference,
  DEFAULT_STUN_URLS,
  roomIceConfig,
  roomConfiguration,
  beginNamedConnection,
} from "../lib/roomConnection";

import p2party from "../protocol/sdk";
import { localNetwork } from "../protocol/localNetwork";

import {
  createRecoverableIdentity,
  getIdentityBackupStatus,
  identityBackupIsAvailable,
  identityIsRecoverable,
  isInvalidRecoveryPhraseError,
  restoreIdentityFromMnemonic,
  validateMnemonicWords,
} from "../protocol/identityBackup";
import {
  getTransientRoomPin,
  getTransientRoomPolicy,
} from "../protocol/roomAccess";
import {
  immediateRoomPolicy,
  protocolV4,
  type MessageTransferHandle,
  type RoomPolicyV2,
} from "../protocol/v4";
import { useRoomInvite } from "./useRoomInvite";
import {
  namedRoomCryptoEnabled,
  inviteProblemMessage,
  type InviteProblem,
  type PolicyConflict,
} from "../lib/inviteProblems";
import { hasServerConsent } from "../lib/serverNotice";
import { recordNamedEvent } from "../lib/connectionTimeline";
import { useConfiguredSignalingServer } from "./useServerNotice";

import type { Message, Room, State } from "p2party";

export interface MessageWithData extends Message {
  data: string | File;
}

const EMPTY_PEERS: Room["peers"] = [];
const EMPTY_CHANNELS: Room["channels"] = [];
const EMPTY_MESSAGES: Message[] = [];
const EMPTY_COVER_STATUS: NonNullable<Room["coverStatusByPeer"]> = {};
const EMPTY_HANDSHAKE_STATUS: NonNullable<Room["handshakeStatusByPeer"]> = {};

interface UseRoomOptions {
  /**
   * Message records change for every chunk/progress update. Most room chrome
   * does not render messages and should stay outside that hot subscription.
   */
  subscribeToMessages?: boolean;
}

export const useRoom = ({
  subscribeToMessages = true,
}: UseRoomOptions = {}) => {
  const roomInvite = useRoomInvite();
  const roomUrl = roomInvite.kind === "valid" ? roomInvite.roomUrl : undefined;
  const [percentageFilledChunk] = useLocalStorage("percentageFilledChunk", 90);
  const [chunks] = useLocalStorage("chunksToSplitMessage", 1);

  const [signalingServerUrl, setSignalingServerUrl] =
    useConfiguredSignalingServer();
  const [storedStunServerUrls, setStunServerUrls] = useLocalStorage<string[]>(
    "stunServerUrls",
    DEFAULT_STUN_URLS,
  );
  // Prerendering cannot know a browser's saved server preferences. Match its
  // default labels on the first hydration render, then reveal the already-read
  // saved values. The room invitation uses the same hydration boundary, so an
  // initial automatic join cannot race ahead with the default server URL.
  const hydrated = useHydrated();
  const stunServerUrls = hydrated ? storedStunServerUrls : DEFAULT_STUN_URLS;

  const keyPair = useSelector(p2party.keyPairSelector);
  const roomView = useSelector((state: State) => {
    const room = p2party
      .roomSelector(state)
      .find((candidate) => candidate.url === roomUrl);
    return {
      // Revisiting a saved background room selects it again in the SDK and
      // requests current introductions on the existing verified socket.
      active:
        room !== undefined &&
        room.signalingActive !== false &&
        p2party.commonStateSelector(state).currentRoomUrl === roomUrl,
      id: room?.id ?? "",
      onlyConnectWithKnownAddresses:
        room?.onlyConnectWithKnownAddresses ?? false,
      policy: room?.policy,
      peers: room?.peers ?? EMPTY_PEERS,
      peerPresence: room?.peerPresence,
      channels: room?.channels ?? EMPTY_CHANNELS,
      coverStatusByPeer: room?.coverStatusByPeer ?? EMPTY_COVER_STATUS,
      handshakeStatusByPeer:
        room?.handshakeStatusByPeer ?? EMPTY_HANDSHAKE_STATUS,
    };
  }, shallowEqual);
  // A failed handle can outlive its roster entry. Count each current peer by
  // its own handshake so an older failure never hides a new connection.
  const { reachablePeers, connectingPeers } = useMemo(() => {
    const reachablePeers: Room["peers"] = [];
    let connectingPeers = 0;
    for (const peer of roomView.peers) {
      const status = roomView.handshakeStatusByPeer[peer.peerId]?.status;
      if (status === "authenticated") reachablePeers.push(peer);
      else if (
        status === "authenticating" ||
        (status !== "failed" &&
          !roomView.peerPresence?.[peer.peerId]?.departure)
      )
        connectingPeers++;
    }
    return { reachablePeers, connectingPeers };
  }, [roomView.peers, roomView.handshakeStatusByPeer, roomView.peerPresence]);
  const messages = useSelector((state: State) => {
    if (!subscribeToMessages) return EMPTY_MESSAGES;
    return (
      p2party.roomSelector(state).find((candidate) => candidate.url === roomUrl)
        ?.messages ?? EMPTY_MESSAGES
    );
  });
  const signalingServerConnection = useSelector(
    p2party.signalingServerSelector,
  );

  const [selectedChannel, setSelectedChannel] = useState("main");
  const transientPolicy = roomUrl ? getTransientRoomPolicy(roomUrl) : undefined;
  const retainedPolicy = roomView.policy ?? transientPolicy;
  const policyConflict = useMemo((): PolicyConflict | undefined => {
    if (roomInvite.kind !== "valid" || retainedPolicy === undefined)
      return undefined;
    if (
      roomInvite.specifiedPolicy.authMode &&
      retainedPolicy.authMode !== roomInvite.policy.authMode
    )
      return "auth";
    if (
      roomInvite.specifiedPolicy.pqMode &&
      retainedPolicy.pqMode !== roomInvite.policy.pqMode
    )
      return "pq";
    if (
      roomInvite.specifiedPolicy.wireVersion &&
      retainedPolicy.wireVersion !== roomInvite.policy.wireVersion
    )
      return "version";
    if (
      roomInvite.specifiedPolicy.coverMode &&
      (retainedPolicy.coverMode !== roomInvite.policy.coverMode ||
        retainedPolicy.coverCadenceMs !== roomInvite.policy.coverCadenceMs ||
        retainedPolicy.coverLanes !== roomInvite.policy.coverLanes ||
        retainedPolicy.coverFramesPerCell !==
          roomInvite.policy.coverFramesPerCell ||
        retainedPolicy.coverDurationEpochs !==
          roomInvite.policy.coverDurationEpochs)
    )
      return "cover";
    return undefined;
  }, [retainedPolicy, roomInvite]);
  // Why this address cannot be opened, as a kind: the words for it are a
  // fixed set (lib/inviteProblems), never anything taken from the address.
  const roomPolicy = useMemo<RoomPolicyV2>(() => {
    return (
      retainedPolicy ??
      (roomInvite.kind === "valid" ? roomInvite.policy : undefined) ??
      immediateRoomPolicy("nopin")
    );
  }, [retainedPolicy, roomInvite]);
  const roomInviteProblem = useMemo((): InviteProblem | undefined => {
    if (roomInvite.kind === "invalid") return { kind: roomInvite.problem };
    if (policyConflict) return { kind: "conflict", field: policyConflict };
    if (!namedRoomCryptoEnabled(roomPolicy)) return { kind: "retired-crypto" };
    return undefined;
  }, [roomInvite, policyConflict, roomPolicy]);

  const connectToRoom = useCallback(
    async (roomUrl: string) => {
      const report = beginNamedConnection(roomUrl);
      if (!hasServerConsent(signalingServerUrl))
        throw Error(
          "Accept the Terms of Service and Privacy Policy for this room server before connecting.",
        );
      if (requiresDirectConsent())
        throw Error("Allow direct connections in Settings before joining.");
      if (roomInviteProblem)
        throw new Error(inviteProblemMessage(roomInviteProblem));
      const canonicalRoomUrl = p2party.normalizeRoomCapability(roomUrl);
      p2party.observeRoomConnection(
        canonicalRoomUrl,
        (event) => recordNamedEvent(report, event),
        report.signal,
      );
      const rtcConfig = roomIceConfig(
        addressLookupPreference() ? stunServerUrls : [],
      );
      const policy =
        getTransientRoomPolicy(canonicalRoomUrl) ??
        roomView.policy ??
        (roomInvite.kind === "valid"
          ? roomInvite.policy
          : immediateRoomPolicy("nopin"));
      if (!namedRoomCryptoEnabled(policy))
        throw new Error(inviteProblemMessage({ kind: "retired-crypto" }));
      await localNetwork.beginRoom();
      const pin =
        policy.authMode === "pin"
          ? getTransientRoomPin(canonicalRoomUrl)
          : undefined;

      if (policy.authMode === "pin" && !pin)
        throw new Error("Enter the room PIN before connecting");

      try {
        await protocolV4.connect(
          canonicalRoomUrl,
          signalingServerUrl,
          rtcConfig,
          {
            policy,
            pin,
            ...roomConfiguration("named", policy.coverMode).transport,
          },
        );
      } catch (cause) {
        // The library fail-closes on a persisted pre-v4 room policy (it will
        // not silently discard a stored policy — that could downgrade a PIN
        // room). Translate the raw codec error into an actionable message.
        if (
          cause instanceof Error &&
          /unsupported wire version|invalid encoded policy/i.test(cause.message)
        )
          throw Object.assign(
            new Error(
              "This room was saved by the retired protocol v3 build and cannot reconnect under protocol v4. Create a fresh room, or purge this one from the saved rooms list.",
            ),
            { cause },
          );
        throw cause;
      } finally {
        pin?.fill(0);
      }
    },
    [
      roomInvite,
      roomInviteProblem,
      roomView.policy,
      signalingServerUrl,
      stunServerUrls,
    ],
  );

  const connectToSignaling = useCallback(
    async (roomUrl: string) => await connectToRoom(roomUrl),
    [connectToRoom],
  );

  const sendMessage = useCallback(
    (message: string | File, channel: string): MessageTransferHandle => {
      if (!roomView.id) throw new Error("No room was selected");

      return protocolV4.sendMessage(
        message,
        channel,
        roomView.id,
        Math.min(99, Math.max(1, percentageFilledChunk)) / 100,
        chunks,
      );
    },
    [chunks, percentageFilledChunk, roomView.id],
  );

  return {
    roomUrl,
    roomInviteProblem,
    keyPair,
    peerId: keyPair.peerId,
    roomId: roomView.id,
    roomActive: roomView.active,
    onlyConnectWithKnownPeers: roomView.onlyConnectWithKnownAddresses,
    roomPolicy,
    signalingServerUrl,
    setSignalingServerUrl,
    stunServerUrls,
    setStunServerUrls,
    signalingServerConnectionState: signalingServerConnection,
    peers: roomView.peers,
    reachablePeers,
    connectingPeers,
    channels: roomView.channels,
    coverStatusByPeer: roomView.coverStatusByPeer,
    handshakeStatusByPeer: roomView.handshakeStatusByPeer,
    messages,
    selectedChannel,
    connect: connectToRoom,
    connectToSignalingServer: connectToSignaling,
    disconnect: p2party.disconnectFromRoom,
    disconnectFromSignalingServer: p2party.disconnectFromSignalingServer,
    disconnectFromRoom: p2party.disconnectFromRoom,
    disconnectFromAllRooms: p2party.disconnectFromAllRooms,
    disconnectFromPeer: p2party.disconnectFromPeer,
    setOnlyConnectToKnownPeers: p2party.onlyAllowConnectionsFromAddressBook,
    addPeerToAddressBook: p2party.addPeerToAddressBook,
    getPeerFromAddressBook: p2party.getPeerAddressBookEntry,
    removePeerFromAddressBook: p2party.deletePeerFromAddressBook,
    blacklistPeer: p2party.blacklistPeer,
    peerIsBlacklisted: p2party.getPeerIsBlacklisted,
    getAllPastRooms: p2party.getAllExistingRooms,
    // openChannel,
    selectChannel: setSelectedChannel,
    sendMessage,
    readMessage: p2party.readMessage,
    cancelMessage: p2party.cancelMessage,
    deleteMessage: p2party.deleteMessage,
    purge: p2party.purge,
    purgeRoom: p2party.purgeRoom,
    purgeIdentity: p2party.purgeIdentity,
    /**
     * Identity backup and restore. Only an identity created from a recovery
     * phrase can be restored from one, so `getIdentityBackupStatus` is what
     * says whether this device's identity can be backed up at all — read its
     * answer through `identityIsRecoverable`, because an identity that predates
     * this feature reports a `null` derivation rather than "random" — and
     * `createRecoverableIdentity` is how an unrecoverable one is replaced by
     * one that can be, at the cost of a new identity key: peers who saved the
     * old one see this device as someone they have not saved. Both leave
     * signaling disconnected: call `connect` afterwards.
     */
    identityBackupIsAvailable,
    getIdentityBackupStatus,
    identityIsRecoverable,
    createRecoverableIdentity,
    restoreIdentityFromMnemonic,
    validateMnemonicWords,
    isInvalidRecoveryPhraseError,
  };
};
