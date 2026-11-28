import { Fragment } from "react";
import { Outlet, useLocation } from "react-router";
import { Link } from "./link";
import { AccountMenu } from "./SharedWalletBalance";

// Links name the slashed URLs the host answers directly; the bare form costs a
// redirect on every full page load.
const sections = [
  ["Protocol", "/protocol/"],
  ["Roadmap", "/roadmap/"],
  ["Whitepaper", "/whitepaper/"],
  ["Explorer", "/explorer/"],
  ["Rooms", "/rooms/"],
] as const;

// Pages a visitor looks for at the foot of a site: how to build with it,
// what changed, who runs it and how to report a problem.
const more = [
  ["Changelog", "/changelog/"],
  ["Developers", "/developers/"],
  ["Self-hosting", "/self-hosting/"],
  ["Security", "/security/"],
  ["P2PARTY", "/token/"],
  ["About", "/about/"],
] as const;

const licences = [
  [
    "Website",
    "AGPL-3.0-only",
    "https://github.com/p2party/p2party.com/blob/master/LICENSE.md",
  ],
  [
    "SDK",
    "Apache-2.0",
    "https://github.com/p2party/p2party-js/blob/master/LICENSE.md",
  ],
  [
    "Server",
    "Apache-2.0",
    "https://github.com/p2party/p2party-server/blob/master/LICENSE.md",
  ],
] as const;

export function SiteFrame() {
  const path = useLocation().pathname.replace(/\/+$/, "");
  return (
    <div className='site-frame'>
      <a className='site-skip' href='#site-content'>
        Skip to content
      </a>
      <header className='site-header'>
        <nav className='site-bar' aria-label='Site navigation'>
          <Link
            href='/'
            className='site-brand'
            aria-label='p2party home'
            aria-current={path === "" ? "page" : undefined}
          >
            <img src='/logo-cat-tight.svg' width='36' height='36' alt='' />
            p2party
          </Link>
          <div className='site-sections'>
            {sections.map(([label, href]) => (
              <Link
                key={href}
                href={href}
                aria-current={
                  path + "/" === href
                    ? "page"
                    : path.startsWith(href)
                      ? "location"
                      : undefined
                }
              >
                {label}
              </Link>
            ))}
          </div>
          <AccountMenu current={path === "/wallet"} />
        </nav>
      </header>
      <div id='site-content' tabIndex={-1}>
        <Outlet />
      </div>
      <footer className='site-footer'>
        <div className='site-bar'>
          <div className='flex flex-col gap-1'>
            <span>© 2026 p2party</span>
            {/* Confirmed from LICENSE.md and package.json here, the SDK's
                package.json, and the server repository's LICENSE.md. */}
            <p className='text-sm text-zinc-600 dark:text-zinc-300'>
              {licences.map(([part, licence, href], index) => (
                <Fragment key={part}>
                  {index > 0 && " · "}
                  <span className='whitespace-nowrap'>
                    {part}{" "}
                    <Link href={href} className='underline underline-offset-2'>
                      {licence}
                    </Link>
                  </span>
                </Fragment>
              ))}
            </p>
          </div>
          <nav aria-label='More from p2party'>
            <Link
              href='/blog/'
              aria-current={path.startsWith("/blog") ? "location" : undefined}
            >
              Field notes
            </Link>
            {more.map(([label, href]) => (
              <Link
                key={href}
                href={href}
                aria-current={path + "/" === href ? "page" : undefined}
              >
                {label}
              </Link>
            ))}
            <Link
              href='/session-lab/'
              aria-current={path === "/session-lab" ? "page" : undefined}
            >
              Crypto lab
            </Link>
            <Link
              href='/privacy-policy/'
              aria-current={path === "/privacy-policy" ? "page" : undefined}
            >
              Privacy
            </Link>
            <Link
              href='/terms-of-service/'
              aria-current={path === "/terms-of-service" ? "page" : undefined}
            >
              Terms
            </Link>
            <Link href='https://github.com/p2party/p2party.com'>
              Website source
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
