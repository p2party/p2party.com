import { Link } from "./link";
import { LOGO_TIGHT } from "../lib/logo";
import { AccountMenu } from "./SharedWalletBalance";

// Links name the slashed URLs the host answers directly; the bare form costs a
// redirect on every full page load.
const SITE_SECTIONS = [
  ["Protocol", "/protocol/"],
  ["Roadmap", "/roadmap/"],
  ["Whitepaper", "/whitepaper/"],
  ["Explorer", "/explorer/"],
  ["Rooms", "/rooms/"],
] as const;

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
}: {
  path: string;
  inRoom?: boolean;
}) {
  // A room is a place in the rooms section.
  const section = path === "/r" ? "/rooms" : path;
  return (
    <header
      className={
        "site-header site-tokens" + (inRoom ? " site-header-room" : "")
      }
    >
      <nav className='site-bar' aria-label='Site navigation'>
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
          {SITE_SECTIONS.map(([label, href]) => (
            <Link
              key={href}
              href={href}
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
          ))}
        </div>
        <AccountMenu current={path === "/wallet"} inRoom={inRoom} />
      </nav>
    </header>
  );
}
