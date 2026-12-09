import { Fragment } from "react";
import { Outlet, useLocation } from "react-router";
import { InstallBanner } from "./InstallBanner";
import { Link } from "./link";
import { SiteHeader } from "./SiteHeader";
import { usePageHead } from "../hooks/usePageHead";

// Pages a visitor looks for at the foot of a site: how to build with it,
// what changed, who runs it and how to report a problem, and the testnet,
// the separate ledger experiment.
const more = [
  ["Changelog", "/changelog/"],
  ["Developers", "/developers/"],
  ["Self-hosting", "/self-hosting/"],
  ["Security", "/security/"],
  ["Whitepaper", "/whitepaper/"],
  ["Explorer", "/explorer/"],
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
  usePageHead(path || "/");
  return (
    <div className='site-frame'>
      <a className='site-skip' href='#site-content'>
        Skip to content
      </a>
      <SiteHeader path={path} />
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
            {more.map(([label, href]) => (
              <Link
                key={href}
                href={href}
                aria-current={
                  path + "/" === href
                    ? "page"
                    : (path + "/").startsWith(href)
                      ? "location"
                      : undefined
                }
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
      <InstallBanner />
    </div>
  );
}
