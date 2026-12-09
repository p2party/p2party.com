import { useCallFullscreen } from "./useCallFullscreen";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  PhoneIcon,
  PhoneXMarkIcon,
  VideoCameraIcon,
  VideoCameraSlashIcon,
  EllipsisHorizontalIcon,
  AdjustmentsHorizontalIcon,
  EyeIcon,
  EyeSlashIcon,
  SpeakerWaveIcon,
  SpeakerXMarkIcon,
  MicrophoneIcon,
  UserGroupIcon,
  UserPlusIcon,
  PlayIcon,
  ChevronRightIcon,
  MinusIcon,
  WindowIcon,
  Squares2X2Icon,
  ArrowsPointingInIcon,
  ArrowsPointingOutIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { RoomCallKind } from "@p2party/rooms";
import type { RoomPeople, RoomView } from "../../lib/roomView";
import {
  Dialog,
  DialogBody,
  DialogActions,
  DialogDescription,
  DialogTitle,
} from "../dialog";
import { Button } from "../button";
import { primeRoomPlayback } from "./callPlaybackActivation";
import { VoiceWaveform } from "./VoiceWaveform";
import {
  RoomPlaybackElement,
  type RoomPlayerEvents,
} from "./RoomPlaybackElement";
import { callRingtone } from "./callRingtone";
import {
  roomAudioEqualizer,
  type EqualizedAudioTrack,
} from "./callAudioPipeline";
import {
  allRecipientsDeclined,
  callOfferKey,
  pendingAutoAcceptOffers,
  pruneOfferKeys,
  shouldRingForOffers,
} from "./callInvitationState";

type CallSessionWithDecline = NonNullable<RoomView["calls"]>["session"] & {
  decline?: (kind: RoomCallKind, peer: string) => void;
  declined?: (kind: RoomCallKind, peer: string) => boolean;
};

type Call = NonNullable<RoomView["calls"]>;
const controls = [
  { kind: "audio", label: "Voice call", on: PhoneIcon, off: PhoneXMarkIcon },
  {
    kind: "video",
    label: "Video call",
    on: VideoCameraIcon,
    off: VideoCameraSlashIcon,
  },
] as const;
export function RoomCallButtons({ session, report }: Call) {
  const call = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
    session.snapshot,
  );
  return (
    <div className='flex shrink-0 items-center'>
      {controls.map(({ kind, label, on: On, off: Off }) => {
        const enabled = call[kind],
          Icon = enabled ? On : Off;
        return (
          <button
            key={kind}
            type='button'
            aria-label={label}
            aria-pressed={enabled}
            disabled={call.pending.includes(kind)}
            title={`${enabled ? "Turn off" : "Turn on"} ${label.toLowerCase()}`}
            className='inline-flex size-10 cursor-pointer items-center justify-center rounded text-zinc-800 hover:bg-zinc-200 focus-visible:outline-2 disabled:cursor-wait dark:text-zinc-100 dark:hover:bg-zinc-700'
            onClick={() => {
              if (!enabled) primeRoomPlayback(kind, session);
              void session.setEnabled(kind, !enabled).catch((err) => {
                const device = kind === "audio" ? "microphone" : "camera";
                report(
                  err instanceof DOMException && err.name === "NotAllowedError"
                    ? `Allow ${device} access in your browser to join this call.`
                    : `The ${label.toLowerCase()} could not start. Check your ${device} and browser media support.`,
                );
              });
            }}
          >
            <Icon className='size-5' aria-hidden='true' />
          </button>
        );
      })}
    </div>
  );
}
function SelfPreview({ track }: { track: MediaStreamTrack }) {
  const ref = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => {
    const player = ref.current;
    if (!player) return;
    player.srcObject = new MediaStream([track]);
    void player.play().catch(() => {});
    return () => {
      player.pause();
      player.srcObject = null;
    };
  }, [track]);
  return (
    <video
      ref={ref}
      aria-label='Your camera preview'
      autoPlay
      muted
      playsInline
      disableRemotePlayback
      className='call-picture call-mirror'
    />
  );
}

type PlaybackPhase =
  | "connecting"
  | "playing"
  | "blocked"
  | "silent"
  | "buffering"
  | "stalled"
  | "unavailable";

function IncomingMedium({
  session,
  peer,
  name,
  kind,
  url,
  mediaStream,
  qualityPaused,
  joined,
  pending,
  visible,
}: {
  session: Call["session"];
  peer: string;
  name: string;
  kind: RoomCallKind;
  url?: string;
  mediaStream?: MediaStream;
  qualityPaused?: boolean;
  joined: boolean;
  pending: boolean;
  visible: boolean;
}) {
  const player = useRef<HTMLMediaElement | null>(null);
  const equalized = useRef<EqualizedAudioTrack | null>(null);
  const [observed, setObserved] = useState<{
    url: string;
    phase: PlaybackPhase;
  }>();
  const phase =
    observed?.url === url ? (observed?.phase ?? "connecting") : "connecting";
  const allowed = session.receiving(kind, peer);
  const roomAllowed = session.receiving(kind);
  const retry =
    phase === "blocked" ||
    phase === "silent" ||
    phase === "stalled" ||
    phase === "unavailable";
  const audio = kind === "audio";
  const medium = audio ? "Audio" : "Video";
  const action = audio
    ? allowed
      ? "Mute audio"
      : "Unmute audio"
    : allowed
      ? "Hide video"
      : "Show video";

  const currentSource = useCallback(
    (el: HTMLMediaElement) =>
      mediaStream ? el.srcObject === mediaStream : el.src === url,
    [mediaStream, url],
  );
  const mark = useCallback(
    (el: HTMLMediaElement, next: PlaybackPhase) => {
      if (!url || el !== player.current || !currentSource(el)) return;
      session.setPlaying(
        peer,
        kind,
        next === "playing" && (audio || visible),
        url,
      );
      setObserved((prev) =>
        prev?.url === url && prev.phase === next ? prev : { url, phase: next },
      );
    },
    [url, currentSource, session, peer, kind, audio, visible],
  );
  const progressed = useCallback(
    (el: HTMLMediaElement) => {
      if (audio && !mediaStream && el.buffered.length > 0) {
        const last = el.buffered.length - 1;
        const liveEnd = el.buffered.end(last);
        if (
          liveEnd - el.currentTime > 0.25 &&
          !el.seeking &&
          el.readyState >= 2
        ) {
          el.currentTime = Math.max(el.buffered.start(last), liveEnd - 0.04);
        }
      }
      const usingEqualizer = !!(audio && mediaStream && equalized.current);
      if (audio && !usingEqualizer && (el.muted || el.volume === 0)) {
        mark(el, "silent");
        return;
      }
      if (usingEqualizer && !equalized.current?.running) {
        mark(el, "blocked");
        return;
      }
      if (
        !el.paused &&
        !el.ended &&
        el.readyState >= 2 &&
        el.currentTime > 0 &&
        (audio || (el as HTMLVideoElement).videoWidth > 0)
      )
        mark(el, "playing");
    },
    [audio, mediaStream, mark],
  );
  function play(el: HTMLMediaElement) {
    const src = el.src,
      obj = el.srcObject;
    if (audio && equalized.current && !equalized.current.running) {
      void equalized.current.resume().then((ok) => {
        if (ok && el === player.current && currentSource(el)) progressed(el);
      });
    }
    void el.play().catch((err: unknown) => {
      if (
        el !== player.current ||
        el.src !== src ||
        el.srcObject !== obj ||
        !el.paused
      )
        return;
      const cause = err instanceof DOMException ? err.name : "";
      if (cause !== "AbortError")
        mark(el, cause === "NotSupportedError" ? "unavailable" : "blocked");
    });
  }
  // The player is attached once per stream. What it reports changes with the
  // panel (`visible`), which must not detach it: read the latest reporters.
  const reporters = useRef({ mark, progressed });
  useLayoutEffect(() => {
    reporters.current = { mark, progressed };
  }, [mark, progressed]);
  useLayoutEffect(() => {
    const el = player.current;
    if (!el || !url) return;
    el.setAttribute("disableremoteplayback", "");
    const unbind = session.bindPlayback(peer, kind, url, el);
    let eq: EqualizedAudioTrack | null = null;
    if (audio && mediaStream) {
      eq = roomAudioEqualizer.attach(mediaStream, (running) => {
        if (el !== player.current || !currentSource(el)) return;
        if (running) reporters.current.progressed(el);
        else reporters.current.mark(el, "blocked");
      });
      equalized.current = eq;
      // Mute the HTMLAudioElement when Web Audio renders the equalized stream so
      // Chromium keeps the WebRTC audio pipeline active without double output.
      el.muted = !!eq;
    } else {
      equalized.current = null;
    }
    if (mediaStream) el.srcObject = mediaStream;
    else el.src = url;
    // iOS may wait for play before opening a ManagedMediaSource. Show a tap
    // target even if canplay has never fired and the initial play is blocked.
    void el.play().catch((err: unknown) => {
      if (el !== player.current || !currentSource(el) || !el.paused) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setObserved({
        url,
        phase:
          err instanceof DOMException && err.name === "NotSupportedError"
            ? "unavailable"
            : "blocked",
      });
    });
    return () => {
      eq?.dispose();
      if (equalized.current === eq) equalized.current = null;
      if (audio) el.muted = false;
      unbind?.();
      session.setPlaying(peer, kind, false, url);
      el.pause();
      el.srcObject = null;
      el.removeAttribute("src");
      el.load();
    };
  }, [url, mediaStream, peer, kind, audio, session, currentSource]);

  useLayoutEffect(() => {
    const el = player.current;
    if (kind !== "video" || !url || !el) return;
    if (!visible) session.setPlaying(peer, kind, false, url);
    else if (el.paused) void el.play().catch(() => {});
  }, [visible, kind, peer, session, url]);

  let status: string;
  if (!roomAllowed)
    status = audio ? "Room muted for you" : "Room video hidden for you";
  else if (!allowed) status = audio ? "Muted for you" : "Hidden for you";
  else if (pending) status = "Waiting for permission";
  else if (!joined) status = audio ? "Audio off" : "Video off";
  else if (qualityPaused) status = "Video paused to keep voice clear";
  else if (!url)
    status = audio ? "Waiting for their audio" : "Waiting for their video";
  else
    status = {
      connecting: "Connecting",
      playing: "Playing",
      blocked: "Tap Play to start",
      silent: "Muted in player",
      buffering: "Buffering",
      stalled: "Playback stalled",
      unavailable: "Playback unavailable",
    }[phase];
  const handlers: RoomPlayerEvents = {
    volumechange: progressed,
    playing: progressed,
    timeupdate: progressed,
    canplay: (el) => {
      if (url && currentSource(el) && el.paused) play(el);
    },
    waiting: (el) => mark(el, "buffering"),
    stalled: (el) => mark(el, "stalled"),
    pause: (el) => mark(el, "blocked"),
    ended: (el) => mark(el, "unavailable"),
    error: (el) => mark(el, "unavailable"),
  };
  const Icon = audio
    ? allowed
      ? SpeakerWaveIcon
      : SpeakerXMarkIcon
    : allowed
      ? EyeIcon
      : EyeSlashIcon;
  return (
    <>
      <div className={`call-channel call-${kind}`}>
        {audio && (
          <span className='call-wave'>
            <VoiceWaveform
              session={session}
              peer={peer}
              player={player}
              active={allowed && joined && !!url && phase === "playing"}
            />
          </span>
        )}
        <span className='call-channel-status' title={status}>
          <span className='sr-only'>{medium}: </span>
          {status}
        </span>
        <button
          type='button'
          className='call-icon call-quick'
          aria-label={`${action} from ${name} for me`}
          title={`${action} for me · ${status}`}
          aria-description={status}
          aria-pressed={!allowed}
          disabled={!roomAllowed}
          onClick={() => session.setReceiving(kind, !allowed, peer)}
        >
          <Icon aria-hidden='true' />
        </button>
        {url && retry && allowed && (
          <button
            type='button'
            className='call-retry'
            aria-label={`${phase === "silent" ? "Unmute player" : `Play ${kind}`} from ${name}`}
            onClick={() => {
              const el = player.current;
              if (!el) return;
              if (audio && phase === "silent") {
                el.muted = false;
                if (el.volume === 0) el.volume = 1;
              }
              play(el);
            }}
          >
            <PlayIcon aria-hidden='true' />
            {phase === "silent" ? "Unmute audio" : `Resume ${kind}`}
          </button>
        )}
      </div>
      <RoomPlaybackElement
        room={session}
        kind={kind}
        player={player}
        label={
          url && allowed
            ? `${audio ? "Voice" : "Video"} from ${name}`
            : undefined
        }
        controls={phase === "blocked" || phase === "silent"}
        className={!url || !allowed || audio ? "hidden" : "call-picture"}
        handlers={handlers}
      />
    </>
  );
}

export function RoomCallPlayers(props: Call) {
  const { session, members, playbackSettings } = props;
  const call = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
    session.snapshot,
  );
  const [details, setDetails] = useState(false);
  const [compact, setCompact] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [autoAccept, setAutoAccept] = useState(false);
  const [autoAcceptDisabled, setAutoAcceptDisabled] = useState(false);
  // Offers that were waiting when the visitor pressed Decline stay quiet.
  // A call that begins later rings.
  const [silencedOffers, setSilencedOffers] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [rejectedOffers, setRejectedOffers] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [manuallyStopped, setManuallyStopped] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const stage = useRef<HTMLElement>(null);
  const expandControl = useRef<HTMLButtonElement>(null);

  const rawInvitations = call.offers.filter(
    ({ peer, kind }) => !call[kind] && session.receiving(kind, peer),
  );

  // Prune rejected/stopped offer keys once the peer ends that offer so a
  // rejected call can come back later (without ringing).
  useEffect(
    () =>
      session.subscribe(() => {
        const offers = session.snapshot().offers;
        setRejectedOffers((prev) => pruneOfferKeys(prev, offers));
        setManuallyStopped((prev) => pruneOfferKeys(prev, offers));
        setSilencedOffers((prev) => pruneOfferKeys(prev, offers));
      }),
    [session],
  );

  const effectiveAutoAccept =
    autoAccept || ((call.audio || call.video) && !autoAcceptDisabled);

  // Once accepted, automatically accept all other peers' offers by default.
  useEffect(() => {
    const toAccept = pendingAutoAcceptOffers(rawInvitations, {
      autoAccept: effectiveAutoAccept,
      isSending: (kind) => call[kind],
      isReceiving: (kind, peer) => session.receiving(kind, peer),
      isListening: (kind, peer) => session.listening(kind, peer),
      rejected: rejectedOffers,
      manuallyStopped,
    });
    for (const { peer, kind } of toAccept) {
      primeRoomPlayback(kind, session);
      session.setListening(kind, peer, true);
    }
  }, [
    effectiveAutoAccept,
    rawInvitations,
    call,
    rejectedOffers,
    manuallyStopped,
    session,
  ]);

  const invitations = rawInvitations.filter(
    ({ peer, kind }) => !rejectedOffers.has(callOfferKey(peer, kind)),
  );
  const shouldRing = shouldRingForOffers(invitations, {
    ringSuppressed:
      invitations.length > 0 &&
      invitations.every(({ peer, kind }) =>
        silencedOffers.has(callOfferKey(peer, kind)),
      ),
    autoAccept: effectiveAutoAccept,
    isSending: (kind) => call[kind],
    isReceiving: (kind, peer) => session.receiving(kind, peer),
    isListening: (kind, peer) => session.listening(kind, peer),
    rejected: rejectedOffers,
    manuallyStopped,
  });

  useEffect(() => {
    if (shouldRing) callRingtone.start();
    else callRingtone.stop();
  }, [shouldRing]);

  useEffect(() => () => callRingtone.stop(), []);

  const active =
    call.audio ||
    call.video ||
    call.pending.length > 0 ||
    invitations.some(({ peer, kind }) => session.listening(kind, peer));
  const full = useCallFullscreen(active, stage, expandControl);
  const peers = members.filter((member) => !member.you);

  // Close the initiator's call UI once every recipient in the room declines.
  const closingDeclinedRef = useRef(false);
  useEffect(() => {
    const activeKinds = (["audio", "video"] as const).filter((k) => call[k]);
    if (!activeKinds.length) {
      closingDeclinedRef.current = false;
      return;
    }
    const ext = session as CallSessionWithDecline;
    if (!ext.declined) return;
    const shouldClose = allRecipientsDeclined(
      peers,
      activeKinds,
      (kind, peer) => ext.declined!(kind, peer),
      (kind) => call.sendingTo[kind],
    );
    if (shouldClose && !closingDeclinedRef.current) {
      closingDeclinedRef.current = true;
      for (const kind of activeKinds) {
        void session.setEnabled(kind, false).catch(() => {});
      }
    }
  }, [call, peers, session]);

  if (!peers.length && !call.audio && !call.video && !call.pending.length)
    return null;
  const preview = session.cameraPreview;
  const cameras = new Set(
    call.streams
      .filter((stream) => stream.kind === "video")
      .map((stream) => stream.peer),
  );
  const cameraCount = cameras.size + (preview ? 1 : 0);
  const lead = peers.find((member) => cameras.has(member.id))?.id;
  const duet = peers.length === 1 && !!preview && cameras.has(peers[0].id);
  const counts = (["audio", "video"] as const)
    .filter((kind) => call[kind])
    .map((kind) => {
      const receiving = Math.min(peers.length, call.sendingTo[kind]);
      const playing = Math.min(receiving, call.playingFor[kind]);
      const unconfirmed = receiving - playing;
      const full = `${playing} of ${peers.length} playing your ${kind} · ${peers.length - receiving} not receiving${unconfirmed ? ` · ${unconfirmed} unconfirmed` : ""}`;
      return { kind, playing, full };
    });
  return (
    <section
      ref={stage}
      role={full.expanded ? "dialog" : undefined}
      aria-modal={full.expanded || undefined}
      className='call-stage'
      aria-label='Room call'
      hidden={!active && !invitations.length}
      data-incoming-only={!active || undefined}
      data-duet={duet || undefined}
      data-cameras={cameraCount}
      data-compact={(compact && !full.expanded && !minimized) || undefined}
      data-minimized={minimized || undefined}
      data-expanded={full.expanded || undefined}
    >
      {invitations.length > 0 && (
        <div
          className='call-invitations'
          aria-label='Incoming calls'
          role='region'
        >
          {peers.map((member) => {
            const offered = invitations.filter((o) => o.peer === member.id);
            if (!offered.length) return null;
            return (
              <div key={member.id}>
                <span>
                  <bdi>{member.name}</bdi> is sharing{" "}
                  {offered.length === 2 ? "audio and video" : offered[0].kind}.
                </span>
                <div className='call-invitation-actions'>
                  {offered.map(({ kind }) => {
                    const listening = session.listening(kind, member.id);
                    const Icon =
                      kind === "video" ? VideoCameraIcon : SpeakerWaveIcon;
                    const action =
                      kind === "video"
                        ? listening
                          ? "Stop watching"
                          : "Watch"
                        : listening
                          ? "Stop listening"
                          : "Listen";
                    return (
                      <button
                        key={kind}
                        type='button'
                        data-kind={kind}
                        aria-pressed={listening}
                        aria-label={action + " · " + member.name}
                        onClick={() => {
                          const key = callOfferKey(member.id, kind);
                          if (!listening) {
                            primeRoomPlayback(kind, session);
                            setRejectedOffers((prev) => {
                              if (!prev.has(key)) return prev;
                              const next = new Set(prev);
                              next.delete(key);
                              return next;
                            });
                            setManuallyStopped((prev) => {
                              if (!prev.has(key)) return prev;
                              const next = new Set(prev);
                              next.delete(key);
                              return next;
                            });
                            if (!autoAcceptDisabled) setAutoAccept(true);
                          } else {
                            setManuallyStopped((prev) => {
                              const next = new Set(prev);
                              next.add(key);
                              return next;
                            });
                          }
                          session.setListening(kind, member.id, !listening);
                        }}
                      >
                        <Icon aria-hidden='true' />
                        {action}
                      </button>
                    );
                  })}
                  {offered.some(
                    ({ kind }) => !session.listening(kind, member.id),
                  ) &&
                    typeof (session as CallSessionWithDecline).decline ===
                      "function" && (
                      <button
                        type='button'
                        data-action='decline'
                        aria-label={`Decline call · ${member.name}`}
                        onClick={() => {
                          const toDecline = offered.filter(
                            ({ kind }) => !session.listening(kind, member.id),
                          );
                          callRingtone.stop();
                          setSilencedOffers(
                            new Set(
                              rawInvitations.map(({ peer, kind }) =>
                                callOfferKey(peer, kind),
                              ),
                            ),
                          );
                          setRejectedOffers((prev) => {
                            const next = new Set(prev);
                            for (const { kind } of toDecline) {
                              next.add(callOfferKey(member.id, kind));
                            }
                            return next;
                          });
                          const ext = session as CallSessionWithDecline;
                          for (const { kind } of toDecline) {
                            ext.decline?.(kind, member.id);
                          }
                        }}
                      >
                        <XMarkIcon aria-hidden='true' />
                        Decline
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <header className='call-stage-bar'>
        <h2>Room call</h2>
        <span
          className='call-members-total'
          aria-label={`${peers.length + 1} participants`}
        >
          <UserGroupIcon aria-hidden='true' />
          {peers.length + 1}
        </span>
        {full.expanded && <RoomCallButtons {...props} />}
        <div className='call-view-controls'>
          <button
            type='button'
            className='call-icon'
            aria-label={
              effectiveAutoAccept
                ? "Auto-accept new peers (on)"
                : "Auto-accept new peers (off)"
            }
            title={
              effectiveAutoAccept
                ? "Auto-accepting new peers · click to turn off"
                : "Auto-accept new peers"
            }
            aria-pressed={effectiveAutoAccept}
            onClick={() => {
              const next = !effectiveAutoAccept;
              setAutoAccept(next);
              setAutoAcceptDisabled(!next);
            }}
          >
            <UserPlusIcon aria-hidden='true' />
          </button>
          {!minimized && !full.expanded && (
            <button
              type='button'
              className='call-icon call-layout'
              aria-label={compact ? "Expand call view" : "Compact call view"}
              title={compact ? "Expand call view" : "Compact call view"}
              aria-pressed={compact}
              onClick={() => setCompact(!compact)}
            >
              <Squares2X2Icon aria-hidden='true' />
            </button>
          )}
          <button
            type='button'
            className='call-icon'
            aria-label={minimized ? "Restore call" : "Minimize call"}
            aria-expanded={!minimized}
            title={minimized ? "Restore call" : "Minimize call"}
            onClick={(e) => {
              if (full.expanded) full.close();
              setMinimized(!minimized);
              e.currentTarget.focus();
            }}
          >
            {minimized ? (
              <WindowIcon aria-hidden='true' />
            ) : (
              <MinusIcon aria-hidden='true' />
            )}
          </button>
          <button
            type='button'
            ref={expandControl}
            className='call-icon'
            aria-label={full.expanded ? "Exit full screen" : "Full screen call"}
            title={full.expanded ? "Exit full screen" : "Full screen call"}
            aria-pressed={full.expanded}
            onClick={() => {
              if (full.expanded) full.close();
              else {
                setMinimized(false);
                full.open();
              }
            }}
          >
            {full.expanded ? (
              <ArrowsPointingInIcon aria-hidden='true' />
            ) : (
              <ArrowsPointingOutIcon aria-hidden='true' />
            )}
          </button>
        </div>
        {playbackSettings && (
          <button
            type='button'
            className='call-icon call-settings'
            aria-label='Room playback settings'
            title='Room playback settings'
            onClick={() => playbackSettings()}
          >
            <AdjustmentsHorizontalIcon aria-hidden='true' />
          </button>
        )}
      </header>
      <ul
        className='call-stage-grid'
        aria-label='Call participants'
        inert={minimized || undefined}
        aria-hidden={minimized || undefined}
        tabIndex={minimized ? -1 : 0}
      >
        {peers.map((member) => {
          const streams = call.streams.filter(
            (stream) => stream.peer === member.id,
          );
          const camera = cameras.has(member.id);
          return (
            <li
              key={member.id}
              aria-label={member.name}
              className={`call-tile call-peer ${camera ? "call-with-picture" : "call-without-picture"}`}
              data-lead={member.id === lead || undefined}
            >
              <figure>
                <figcaption className='call-caption'>
                  {!camera && (
                    <span className='call-avatar' aria-hidden='true'>
                      {Array.from(member.name.trim())[0]?.toLocaleUpperCase()}
                    </span>
                  )}
                  <span className='call-peer-name'>
                    <bdi>{member.name}</bdi>
                  </span>
                  {playbackSettings && (
                    <button
                      type='button'
                      className='call-icon call-more'
                      title={`Playback options for ${member.name}`}
                      aria-label={`Playback options for ${member.name}`}
                      onClick={() => playbackSettings(member.id)}
                    >
                      <EllipsisHorizontalIcon aria-hidden='true' />
                    </button>
                  )}
                </figcaption>
                {(["audio", "video"] as const).map((kind) => {
                  const stream = streams.find((s) => s.kind === kind);
                  return (
                    <IncomingMedium
                      key={kind}
                      session={session}
                      peer={member.id}
                      name={member.name}
                      kind={kind}
                      joined={session.listening(kind, member.id)}
                      visible={!minimized}
                      pending={call.pending.includes(kind)}
                      url={stream?.url}
                      mediaStream={stream?.mediaStream}
                      qualityPaused={stream?.paused}
                    />
                  );
                })}
              </figure>
            </li>
          );
        })}
        <li
          aria-label='You'
          className={`call-tile call-self ${preview ? "call-with-picture" : "call-without-picture"}`}
        >
          {preview && <SelfPreview track={preview} />}
          <span className='call-self-name'>You</span>
        </li>
      </ul>
      <footer className='call-stage-foot'>
        <span
          className='call-local-mic'
          data-live={call.audio || undefined}
          aria-label={call.audio ? "Microphone on" : "Microphone off"}
        >
          <MicrophoneIcon aria-hidden='true' />
          {call.audio ? "Mic on" : "Mic off"}
          <VoiceWaveform session={session} active={call.audio} />
        </span>
        {counts.length > 0 && (
          <button
            type='button'
            className='call-counts'
            aria-label='Your playback details'
            title='Your playback details'
            onClick={() => setDetails(true)}
          >
            {counts.map(({ kind, playing, full }) => {
              const Icon = kind === "audio" ? SpeakerWaveIcon : EyeIcon;
              return (
                <span key={kind} aria-label={full} role='img' title={full}>
                  <Icon aria-hidden='true' />
                  <span className='call-count-label'>
                    {kind === "audio" ? "Hearing" : "Viewing"}
                  </span>
                  {playing}
                  <span className='call-denominator'>/{peers.length}</span>
                </span>
              );
            })}
            <ChevronRightIcon aria-hidden='true' />
          </button>
        )}
      </footer>
      {details && (
        <Dialog open onClose={() => setDetails(false)} size='sm'>
          <DialogTitle>Your playback details</DialogTitle>
          <DialogBody>
            <div className='grid gap-3 text-sm'>
              {counts.map(({ kind, full }) => (
                <p key={kind}>{full}</p>
              ))}
              {!counts.length && <p>Your microphone and camera are off.</p>}
            </div>
          </DialogBody>
          <DialogActions>
            <Button onClick={() => setDetails(false)}>Done</Button>
          </DialogActions>
        </Dialog>
      )}
    </section>
  );
}

/** Listening and viewing preferences live on the SDK call, independently from the capture buttons. */
export function CallPlaybackSettings({
  session,
  members,
  scope,
  choose,
  close,
}: {
  session: Call["session"];
  members: NonNullable<RoomPeople["members"]>;
  scope: string;
  choose: (scope: string) => void;
  close: () => void;
}) {
  useSyncExternalStore(session.subscribe, session.snapshot);
  const peer = scope || undefined;
  const absent = !!peer && !members.some((member) => member.id === peer);
  return (
    <Dialog open onClose={close} size='sm'>
      <DialogTitle>Incoming media</DialogTitle>
      <DialogDescription>
        Choose whose audio and video play on this device.
      </DialogDescription>
      <DialogBody>
        <label className='grid gap-1 text-sm font-medium'>
          Apply to
          <select
            value={scope}
            onChange={(e) => choose(e.target.value)}
            className='min-h-11 w-full rounded border border-zinc-400 bg-white px-2 text-zinc-950 dark:bg-zinc-900 dark:text-white'
          >
            <option value=''>Everyone in this room</option>
            {absent && <option value={scope}>Participant who left</option>}
            {members
              .filter((m) => !m.you)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
        <fieldset className='mt-3 space-y-1' disabled={absent}>
          <legend className='sr-only'>Playback for me</legend>
          {controls.map(({ kind }) => {
            const roomBlocked = !!peer && !session.receiving(kind);
            const label =
              kind === "audio"
                ? peer
                  ? "Mute audio for me"
                  : "Mute all incoming audio"
                : peer
                  ? "Hide video for me"
                  : "Hide all incoming video";
            return (
              <div key={kind}>
                <label className='flex min-h-11 cursor-pointer items-center gap-3 text-sm has-disabled:cursor-default'>
                  <input
                    type='checkbox'
                    className='size-5 accent-indigo-600'
                    checked={!session.receiving(kind, peer)}
                    disabled={roomBlocked}
                    aria-describedby={
                      roomBlocked ? `incoming-room-${kind}` : undefined
                    }
                    onChange={(e) =>
                      session.setReceiving(kind, !e.target.checked, peer)
                    }
                  />
                  {label}
                </label>
                {roomBlocked && (
                  <p
                    id={`incoming-room-${kind}`}
                    className='pl-8 text-xs text-zinc-500 dark:text-zinc-400'
                  >
                    {kind === "audio"
                      ? "Room audio is muted for you."
                      : "Room video is hidden for you."}
                  </p>
                )}
              </div>
            );
          })}
        </fieldset>
      </DialogBody>
      <DialogActions>
        <Button onClick={close}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
