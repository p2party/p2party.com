import { Link } from "./link";
import { SiteBrand } from "./SiteBrand";
import { AccountMenu } from "./SharedWalletBalance";
import { ROOM_PATH } from "../pages/routeTable";
import { usePeerRoomEntry } from "../lib/peerRoom";
import { useRoomUnread } from "../lib/roomUnread";
import type { ReactNode } from "react";

// Links name the slashed URLs the host answers directly; the bare form costs a
// redirect on every full page load. The whitepaper and the explorer belong to
// the testnet, a separate experiment, and sit in the footer.
const SITE_SECTIONS = [
  ["Protocol", "/protocol/"],
  ["Roadmap", "/roadmap/"],
  ["Blog", "/blog/"],
  ["Rooms", ROOM_PATH],
] as const;

export function SiteSections({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  const unread = useRoomUnread();
  return SITE_SECTIONS.map(([label, href]) => (
    <Link
      key={href}
      href={href}
      aria-description={
        href === ROOM_PATH && unread
          ? unread.count +
            (unread.count === 1 ? " unread message" : " unread messages")
          : undefined
      }
      onClick={onNavigate}
      aria-current={
        path + "/" === href
          ? "page"
          : (path + "/").startsWith(href)
            ? "location"
            : undefined
      }
    >
      {label}
      {href === ROOM_PATH && unread && (
        <span className='room-unread-badge' aria-hidden='true'>
          {unread.count > 99 ? "99+" : unread.count}
        </span>
      )}
    </Link>
  ));
}

/**
 * The site's header: the logo that goes home, the sections and the account
 * menu. Every page wears this one, the rooms included, so moving between the
 * content pages and a room never feels like changing sites.
 *
 * `path` is the current pathname without its trailing slash. In a room the
 * account menu opens its pages in a new tab, as it always has there: they
 * are separate documents, and leaving this one would close the room.
 */
export function SiteHeader({
  path,
  inRoom = false,
  roomMenu,
}: {
  path: string;
  inRoom?: boolean;
  roomMenu?: ReactNode;
}) {
  const { request } = usePeerRoomEntry();
  return (
    <header
      className={
        "site-header site-tokens" + (inRoom ? " site-header-room" : "")
      }
    >
      <nav className='site-bar' aria-label='Site navigation'>
        {roomMenu}
        <SiteBrand current={path === ""} />
        <div className='site-sections'>
          <SiteSections path={path} />
        </div>
        <AccountMenu
          current={path === "/wallet"}
          inRoom={inRoom || !!request}
        />
      </nav>
    </header>
  );
}
