import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router";
import {
  PRIVATE_GROUP_HOST_EVENT,
  loadGroup,
  type PrivateGroupRequest,
} from "../lib/openPrivateGroup";
import {
  GROUP_HANDOFF_KEY,
  isPrivateGroupInviteFragment,
} from "../lib/privateGroupInviteRoute";
import type { VolunteerGroup } from "./PrivateGroupDialog";
import type { GroupHandoff } from "../lib/groupReload";

import {
  isVolunteerInviteFragment,
  VOLUNTEER_SETTINGS_EVENT,
  VOLUNTEER_SETTINGS_FRAGMENT,
} from "../lib/openVolunteerSettings";

const loadDialog = () => import("./VolunteerDialog");
const VolunteerDialog = lazy(loadDialog);
const RoomSetupAlert = lazy(() => import("./RoomSetupAlert"));
const GroupHost = lazy(async () => ({
  default: (await loadGroup()).PrivateGroupHostDialog,
}));
const GroupGuest = lazy(async () => ({
  default: (await loadGroup()).PrivateGroupGuestDialog,
}));
type GroupRequest =
  | {
      host: true;
      namedRoom: boolean;
      configure: boolean;
      initialLookup?: PrivateGroupRequest["initialLookup"];
      handoff?: GroupHandoff;
      volunteer?: VolunteerGroup;
    }
  | { host: false; fragment: string };

export default function PeerIntroductions() {
  const { pathname, key } = useLocation();
  const [request, setRequest] = useState<{ fragment?: string } | null>(null);
  const [group, setGroup] = useState<GroupRequest | null>(null);
  const [namedSetup, setNamedSetup] = useState(false);
  useEffect(() => {
    // Reviewing either private fragment gives the website the same asset
    // requests as an ordinary visit. Discovery waits for server consent.
    if (pathname === "/") void Promise.allSettled([loadDialog(), loadGroup()]);
  }, [pathname]);
  useEffect(() => {
    const show = () => setRequest({});
    const host = (event: Event) => {
      setGroup({
        host: true,
        ...(event as CustomEvent<PrivateGroupRequest>).detail,
      });
    };
    let active = true;
    let reading = 0;
    const readLocation = async (traversed = false) => {
      const attempt = ++reading;
      const { pathname, search, hash } = window.location;
      try {
        if (
          (!hash || isPrivateGroupInviteFragment(hash)) &&
          sessionStorage.getItem(GROUP_HANDOFF_KEY)
        ) {
          const { takeGroupHandoff } = await import("../lib/groupReload");
          if (!active || reading !== attempt || window.location.hash !== hash)
            return;
          const handoff = takeGroupHandoff(hash, traversed);
          if (handoff) {
            if (hash)
              window.history.replaceState(
                window.history.state,
                "",
                pathname + search,
              );
            setGroup({
              host: true,
              namedRoom: handoff.namedRoom,
              configure: false,
              handoff,
            });
            return;
          }
        }
      } catch {
        /* Tab storage can be disabled. */
      }
      if (hash.startsWith("#group-booking=")) {
        setGroup({ host: true, namedRoom: false, configure: true });
        return;
      }
      if (isPrivateGroupInviteFragment(hash)) {
        setGroup({ host: false, fragment: hash });
      } else if (
        isVolunteerInviteFragment(hash) ||
        hash === VOLUNTEER_SETTINGS_FRAGMENT
      ) {
        setRequest(
          hash === VOLUNTEER_SETTINGS_FRAGMENT ? {} : { fragment: hash },
        );
      } else return;
      window.history.replaceState(window.history.state, "", pathname + search);
    };
    const read = () => void readLocation();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void readLocation(true);
    };
    read();
    window.addEventListener(VOLUNTEER_SETTINGS_EVENT, show);
    window.addEventListener(PRIVATE_GROUP_HOST_EVENT, host);
    window.addEventListener("hashchange", read);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener(VOLUNTEER_SETTINGS_EVENT, show);
      window.removeEventListener(PRIVATE_GROUP_HOST_EVENT, host);
      active = false;
      window.removeEventListener("hashchange", read);
      window.removeEventListener("pageshow", onShow);
    };
  }, [key]);
  return (
    <Suspense fallback={null}>
      {request && (
        <VolunteerDialog
          request={request}
          groupOpen={!!group}
          onIntroduced={(volunteer) => {
            setGroup({
              host: true,
              namedRoom: false,
              configure: false,
              volunteer,
            });
          }}
        />
      )}
      {group &&
        (group.host ? (
          <GroupHost
            key={group.handoff?.claim}
            namedRoom={group.namedRoom}
            configure={group.configure}
            initialLookup={group.initialLookup}
            handoff={group.handoff}
            volunteer={group.volunteer}
            onDismiss={() => setGroup(null)}
            onNamedRoom={() => setNamedSetup(true)}
          />
        ) : (
          <GroupGuest
            key={group.fragment}
            fragment={group.fragment}
            onDismiss={() => setGroup(null)}
            onNamedRoom={() => setNamedSetup(true)}
          />
        ))}
      {namedSetup && <RoomSetupAlert isOpen setIsOpen={setNamedSetup} words />}
    </Suspense>
  );
}
