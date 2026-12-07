import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { loadGroup } from "../lib/openPrivateGroup";
import { forgetRetiredHandoffs } from "../lib/retiredHandoffs";
import {
  GROUP_HANDOFF_KEY,
  isPrivateGroupInviteFragment,
  isRetiredRoomLink,
} from "@p2party/rooms";
import { ROOM_PATH } from "../lib/roomRoutes";
import {
  closePeerRoom,
  isWordsSeat,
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

const isRoomPage = (pathname: string) =>
  pathname.replace(/\/+$/, "") + "/" === ROOM_PATH;

/**
 * The rooms and introductions a visitor opens: a room kept by its members,
 * and volunteering to introduce two people.
 *
 * It reads every address the site opens. A room link is taken out of the
 * address at once and handed to the room page in memory. The room itself
 * lives here, above the pages, so it stays open while the visitor reads
 * another page of the site; the room page shows it.
 */
export default function PeerIntroductions() {
  const { pathname, key } = useLocation();
  const navigate = useNavigate();
  const onRoomPage = isRoomPage(pathname);
  const { request } = usePeerRoomEntry();
  const showing = usePeerRoomShowing();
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
      const { hash } = window.location;
      const invited = isPrivateGroupInviteFragment(hash);
      // A reload out of a room of an earlier release: its record cannot be
      // restored, and the room page says why.
      if (!hash && !peerRoomEntry().request && forgetRetiredHandoffs()) {
        openPeerRoom({ kind: "retired" });
        return;
      }
      try {
        if ((!hash || invited) && sessionStorage.getItem(GROUP_HANDOFF_KEY)) {
          const { takeGroupHandoff } = await import("../lib/groupHandoff");
          if (!active || reading !== attempt || window.location.hash !== hash)
            return;
          const handoff = takeGroupHandoff(hash, traversed);
          if (handoff) {
            // A reload reopens the room where the visitor was. A link to a
            // room this tab still holds reopens it on the room page. A tab
            // that was still joining, by a link or by words, joins again as
            // the identity it had.
            openPeerRoom(
              "state" in handoff
                ? { kind: "restore", handoff }
                : isWordsSeat(handoff)
                  ? { kind: "door", ...handoff.words, seat: handoff }
                  : {
                      kind: "join",
                      fragment: new URL(handoff.joining.link).hash,
                      seat: handoff,
                    },
            );
            if (hash) void navigate(ROOM_PATH, { replace: true });
            return;
          }
        }
      } catch {
        /* Tab storage can be disabled. */
      }
      if (hash.startsWith("#group-booking=")) {
        // A paid introduction's checkout returns here. The room's setup
        // reads the booking from the address and removes it.
        if (!peerRoomEntry().request) {
          openPeerRoom({ kind: "create", configure: true });
          void navigate(ROOM_PATH + hash, { replace: true });
        }
      } else if (invited || isRetiredRoomLink(hash)) {
        // The link is a secret: it leaves the address before anything else,
        // and the room page reads it from memory, once. A words-and-PIN
        // room's link is read there too, and says it is retired.
        openPeerRoom({ kind: "join", fragment: hash });
        void navigate(ROOM_PATH, { replace: true });
      } else if (
        isVolunteerInviteFragment(hash) ||
        hash === VOLUNTEER_SETTINGS_FRAGMENT
      ) {
        setVolunteering(
          hash === VOLUNTEER_SETTINGS_FRAGMENT ? {} : { fragment: hash },
        );
        const { pathname, search } = window.location;
        window.history.replaceState(
          window.history.state,
          "",
          pathname + search,
        );
      } else if (
        isRoomPage(window.location.pathname) &&
        !peerRoomEntry().request
      ) {
        // The room page with no room in this tab asks for an invitation,
        // and reads whatever else its address holds as one.
        openPeerRoom({ kind: "join", fragment: hash });
        if (hash) void navigate(ROOM_PATH, { replace: true });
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
        <p
          role='status'
          className='fixed inset-0 z-[90] grid place-items-center bg-white text-lg font-semibold text-zinc-950 dark:bg-black dark:text-white'
        >
          Opening the invitation…
        </p>
      )}
      <Suspense fallback={null}>
        {volunteering && (
          <VolunteerDialog
            request={volunteering}
            groupOpen={!!request}
            onIntroduced={(volunteer) => {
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
              closePeerRoom();
              if (onRoomPage) void navigate("/");
            }}
          />
        )}
      </Suspense>
    </>
  );
}
