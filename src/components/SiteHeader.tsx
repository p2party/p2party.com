import { Link } from "./link";
import { LOGO_TIGHT } from "../lib/logo";
import { AccountMenu } from "./SharedWalletBalance";
import { usePeerRoomEntry } from "../lib/peerRoom";
import { ROOM_PATH } from "../lib/roomRoutes";
import type { ReactNode } from "react";

// Links name the slashed URLs the host answers directly; the bare form costs a
// redirect on every full page load. The whitepaper and the explorer belong to
// the testnet, a separate experiment, and sit in the footer.
const SITE_SECTIONS = [
  ["Protocol", "/protocol/"],
  ["Roadmap", "/roadmap/"],
  ["Blog", "/blog/"],
  ["Rooms", "/rooms/"],
  ...(import.meta.env?.VITE_TRANSFER_OFFERED === "true"
    ? [["File transfer", "/transfer/"] as const]
    : []),
] as const;

export function SiteSections({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  const section = path === "/r" ? "/rooms" : path;
  // A room this tab has open stays open while the visitor reads other
  // pages. From them, the rooms link leads back to it.
  const { request } = usePeerRoomEntry();
  const sections =
    request && path !== "/r"
      ? SITE_SECTIONS.map(([label, href]) =>
          href === "/rooms/"
            ? (["Your room", ROOM_PATH] as const)
            : ([label, href] as const),
        )
      : SITE_SECTIONS;
  return sections.map(([label, href]) => (
    <Link
      key={href}
      href={href}
      onClick={onNavigate}
      aria-current={
        path + "/" === href
          ? "page"
          : (section + "/").startsWith(href)
            ? "location"
            : undefined
      }
    >
      {label}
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
  return (
    <header
      className={
        "site-header site-tokens" + (inRoom ? " site-header-room" : "")
      }
    >
      <nav className='site-bar' aria-label='Site navigation'>
        {roomMenu}
        <Link
          href='/'
          className='site-brand'
          aria-label='p2party home'
          aria-current={path === "" ? "page" : undefined}
        >
          <img src={LOGO_TIGHT} width='36' height='36' alt='' />
          p2party
        </Link>
        <div className='site-sections'>
          <SiteSections path={path} />
        </div>
        <AccountMenu current={path === "/wallet"} inRoom={inRoom} />
      </nav>
    </header>
  );
}
