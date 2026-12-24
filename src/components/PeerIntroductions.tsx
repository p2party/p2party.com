import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { loadGroup } from "../lib/openPrivateGroup";
import { forgetRetiredHandoffs } from "../lib/retiredHandoffs";
import { GROUP_HANDOFF_KEY, isRetiredRoomLink } from "@p2party/rooms";
import { isRoomInviteFragment, localRoomId } from "../lib/roomAddress";
import { identityAction, isRoomPath, ROOM_PATH } from "../pages/routeTable";
import {
  closePeerRoom,
  heldPeerRoom,
  hidePeerRoomPage,
  openPeerRoom,
  peerRoomExamined,
  peerRoomEntry,
  usePeerRoomEntry,
  usePeerRoomShowing,
} from "../lib/peerRoom";
import {
  isVolunteerInviteFragment,
  VOLUNTEER_SETTINGS_EVENT,
  VOLUNTEER_SETTINGS_FRAGMENT,
} from "../lib/openVolunteerSettings";

const loadDialog = () => import("./VolunteerDialog");
const VolunteerDialog = lazy(loadDialog);
const PeerRoom = lazy(async () => ({ default: (await loadGroup()).PeerRoom }));

/**
 * The rooms and introductions a visitor opens: a room kept by its members,
 * and volunteering to introduce two people.
 *
 * The room lives above the routes. Reading a different page hides its UI
 * while the session keeps receiving messages until the member leaves.
 */
export default function PeerIntroductions() {
  const { pathname, key } = useLocation();
  const navigate = useNavigate();
  const onRoomPage = isRoomPath(pathname);
  const previousRoomPage = useRef(onRoomPage);
  useEffect(() => {
    const leaving = previousRoomPage.current && !onRoomPage;
    previousRoomPage.current = onRoomPage;
    if (leaving) hidePeerRoomPage();
  }, [onRoomPage]);
  const { request } = usePeerRoomEntry();
  const showing = usePeerRoomShowing();
  useEffect(() => {
    if (!request) return;
    const open = () => {
      if (heldPeerRoom() && !isRoomPath(window.location.pathname))
        void navigate(ROOM_PATH);
    };
    const fromWorker = (event: MessageEvent) => {
      if (event.data?.type === "p2party-open-room") open();
    };
    navigator.serviceWorker?.addEventListener?.("message", fromWorker);
    window.addEventListener("p2party-open-room", open);
    return () => {
      navigator.serviceWorker?.removeEventListener?.("message", fromWorker);
      window.removeEventListener("p2party-open-room", open);
    };
  }, [navigate, request]);
  const [volunteering, setVolunteering] = useState<{
    fragment?: string;
  } | null>(null);
  useEffect(() => {
    // Every home visit fetches both, so reviewing a volunteer's offer gives
    // the website the same asset requests as an ordinary visit, and Create
    // opens at once. The room page fetches the room's code on every visit
    // too (ChatLayout). The fragment never leaves the browser, and discovery
    // waits for server consent.
    if (pathname === "/") void Promise.allSettled([loadDialog(), loadGroup()]);
  }, [pathname]);
  useEffect(() => {
    const show = () => setVolunteering({});
    let active = true;
    let reading = 0;
    const readLocation = async (traversed = false) => {
      const attempt = ++reading;
      const { hash, pathname, search } = window.location;
      const invited = isRoomInviteFragment(hash);
      const roomPage = isRoomPath(pathname);
      const volunteer =
        isVolunteerInviteFragment(hash) || hash === VOLUNTEER_SETTINGS_FRAGMENT;
      const browsing =
        !roomPage &&
        !volunteer &&
        (pathname !== "/" ||
          (!invited &&
            !isRetiredRoomLink(hash) &&
            !hash.startsWith("#group-booking=")));
      if (roomPage && identityAction(hash)) {
        peerRoomExamined();
        return;
      }
      const localAddress = roomPage && !!localRoomId(hash);
      const boundAddress =
        roomPage && !!hash && history.state?.roomBoundFragment === hash;
      const hostAddress =
        invited &&
        roomPage &&
        !history.state?.roomBoundFragment &&
        window.history.state?.roomHostAddress === true;
      const current = peerRoomEntry().request;
      // The room page handles a second invitation without replacing this
      // session or taking another room's single-use reload claim.
      if (heldPeerRoom() && !traversed && !volunteer) {
        if (invited && !roomPage && !browsing)
          void navigate(ROOM_PATH + hash, { replace: true });
        return;
      }
      const stale = () =>
        !active ||
        reading !== attempt ||
        window.location.hash !== hash ||
        peerRoomEntry().request !== current;
      if (
        !traversed &&
        current &&
        ((boundAddress && history.state?.roomRequestId === current.id) ||
          hostAddress)
      )
        return;
      const guestAddress =
        invited && roomPage && window.history.state?.roomGuestAddress === true;
      if (
        !traversed &&
        guestAddress &&
        (current?.kind === "restore" ||
          (current?.kind === "join" && current.fragment === hash))
      )
        return;
      // A reload out of a room of an earlier release: its record cannot be
      // restored, and the room page says why.
      if (!browsing && !hash && !current && forgetRetiredHandoffs()) {
        openPeerRoom({ kind: "retired" });
        return;
      }
      try {
        if (
          (browsing || !hash || invited || localAddress) &&
          sessionStorage.getItem(GROUP_HANDOFF_KEY)
        ) {
          const { takeGroupHandoff, requestForHandoff } =
            await import("../lib/groupHandoff");
          if (stale()) return;
          const handoff = takeGroupHandoff(
            browsing || hostAddress ? "" : hash,
            traversed,
            browsing,
          );
          if (handoff) {
            // A reload reopens the room where the visitor was. A link to a
            // room this tab still holds reopens it on the room page. A tab
            // that was still joining, by a link or by words, joins again as
            // the identity it had.
            openPeerRoom(requestForHandoff(handoff));
            if (!roomPage && !browsing)
              void navigate(ROOM_PATH + hash, { replace: true });
            return;
          }
        }
      } catch {
        /* Tab storage can be disabled. */
      }
      if (browsing || localAddress) {
        peerRoomExamined();
      } else if (hash.startsWith("#group-booking=")) {
        // A paid introduction's checkout returns here. The room's setup
        // reads the booking from the address and removes it.
        if (!peerRoomEntry().request) {
          openPeerRoom({ kind: "create", configure: true });
          void navigate(ROOM_PATH + hash, { replace: true });
        }
      } else if (volunteer) {
        setVolunteering(
          hash === VOLUNTEER_SETTINGS_FRAGMENT ? {} : { fragment: hash },
        );
        window.history.replaceState(
          window.history.state,
          "",
          pathname + search,
        );
      } else if (
        invited ||
        isRetiredRoomLink(hash) ||
        (roomPage && hash && !peerRoomEntry().request)
      ) {
        // Keep a reusable invitation in the fragment so copying or reloading
        // the page during admission still opens the same room.
        if (invited) {
          const { shareableRoomInvitation } = await loadGroup();
          if (stale()) return;
          if (shareableRoomInvitation(hash)) {
            if (!roomPage) {
              void navigate(ROOM_PATH + hash, { replace: true });
              return;
            }
            history.replaceState(
              {
                ...history.state,
                roomGuestAddress: true,
                roomGroupId: undefined,
                roomRequestId: undefined,
                roomBoundFragment: hash,
              },
              "",
            );
            openPeerRoom({ kind: "join", fragment: hash, hostedCode: true });
            return;
          }
        }
        openPeerRoom({ kind: "join", fragment: hash, hostedCode: roomPage });
        void navigate(ROOM_PATH, { replace: true });
      } else peerRoomExamined();
    };
    const read = () => void readLocation();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void readLocation(true);
    };
    read();
    window.addEventListener(VOLUNTEER_SETTINGS_EVENT, show);
    window.addEventListener("hashchange", read);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener(VOLUNTEER_SETTINGS_EVENT, show);
      active = false;
      window.removeEventListener("hashchange", read);
      window.removeEventListener("pageshow", onShow);
    };
  }, [key, navigate]);
  return (
    <>
      {request?.kind === "join" && !onRoomPage && !showing && (
        // An earlier link names the home page. Say what is happening while
        // the room page's code arrives, instead of showing the home page.
        // Once the room shows, the visitor may read other pages over it.
        <p role='status' className='room-opening'>
          Opening the room link…
        </p>
      )}
      <Suspense fallback={null}>
        {volunteering && (
          <VolunteerDialog
            request={volunteering}
            groupOpen={!!request}
            onIntroduced={(volunteer) => {
              if (heldPeerRoom()) {
                volunteer.channel.close();
                return;
              }
              openPeerRoom({ kind: "volunteer", volunteer });
              void navigate(ROOM_PATH);
            }}
          />
        )}
        {request && (
          <PeerRoom
            key={request.id}
            request={request}
            onClose={() => {
              if (peerRoomEntry().request?.id !== request.id) return;
              closePeerRoom();
              if (isRoomPath(window.location.pathname))
                void navigate(ROOM_PATH, { replace: true });
            }}
          />
        )}
      </Suspense>
    </>
  );
}
