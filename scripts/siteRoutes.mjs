// ============================================================================
// The prerendered routes and what each one says about itself.
//
// One table, read by the prerenderer and by the tests that check its output,
// so the two cannot disagree about which pages exist or what they are called.
// ============================================================================
import { readFileSync } from "node:fs";

const content = (path) =>
  JSON.parse(readFileSync(new URL(`../src/content/${path}`, import.meta.url)));

export const ORIGIN = "https://p2party.com";

export const manifest = content("blog/index.json");

// One description and canonical per route. Without these every prerendered
// page inherited the landing page's, so eleven URLs advertised themselves as
// the same document -- the classic way to get your own pages treated as
// duplicates of each other.
const guides = content("guides.json");
const explorer = content("explorer.json");
const STATIC_ROUTES = [
  ...Object.values(explorer).map((route) => ({
    ...route,
    title: `${route.title} · p2party`,
  })),
  ...Object.entries(guides).map(([slug, { title, description }]) => ({
    path: `/${slug}`,
    title: `${title} · p2party`,
    description,
  })),
  {
    path: "/",
    title: "p2party · Private rooms and peer-to-peer file sharing",
    description:
      "Chat and send files directly between browsers. Learn how blind rendezvous, hybrid cryptography and verifiable voting power work in p2party.",
  },
  {
    path: "/privacy-policy",
    title: "Privacy policy · p2party",
    description:
      "What p2party's signaling service can and cannot see, what is stored, and for how long.",
  },
  {
    path: "/terms-of-service",
    title: "Terms of service · p2party",
    description: "The terms covering use of p2party.com.",
  },
  {
    path: "/blind-chat",
    title: "Blind chat · p2party",
    description:
      "Invite one person to chat. Two rendezvous stores introduce your browsers, then messages travel directly between you.",
  },
  {
    path: "/blind-chat/demo",
    title: "Blind chat demo · p2party",
    description:
      "Try blind discovery on one device. Two temporary peers find one another in encrypted batches inside your browser.",
  },
  {
    path: "/transfer",
    noindex: process.env.VITE_TRANSFER_OFFERED !== "true",
    title: "Private file transfers · p2party",
    description:
      "Share an encrypted file by link. Volunteer operators and browsers serve its verified pieces.",
  },
  {
    path: "/session-lab",
    // The page's heading and the footer link call it the crypto lab.
    title: "Crypto lab · p2party",
    description:
      "Run the protocol-v4 handshake and Double Ratchet in your browser, with no network and no room, and watch each step.",
  },
  {
    path: "/blog",
    title: "Field notes · Cryptography and democratic representation · p2party",
    description: manifest.series.description,
  },
];

export const ROUTE_META = new Map([
  ...STATIC_ROUTES.map((route) => [route.path, route]),
  ...manifest.posts.map((post) => [
    post.href,
    {
      path: post.href,
      title: `${post.title} · p2party`,
      description: post.description,
      article: post,
    },
  ]),
]);

/**
 * Rendered for their chrome, never indexed.
 *
 * A room is addressed by a secret capability and the saved-room list is
 * per-device, so neither belongs in an index -- but the sidebar, header and
 * layout around them are the same for everyone, and shipping those as static
 * HTML is what stops a room invite from opening on a blank page. The pages
 * render their pre-data state here for free: server rendering never runs
 * effects, so the room list is its skeleton rather than this machine's.
 */
export const PRIVATE_ROUTES = [
  {
    path: "/r",
    title: "Room · p2party",
    // What a link preview of a room invitation shows. The invitation itself
    // is in the fragment, which is never sent to the server or the previewer.
    description:
      "Join a p2party room from an invitation link. Messages and files are encrypted end to end between the browsers in the room.",
    noindex: true,
  },
  {
    path: "/rooms",
    title: "Your rooms · p2party",
    description:
      "Create a p2party room, or join one with its invitation link or its words and PIN.",
    noindex: true,
  },
];

for (const route of PRIVATE_ROUTES) ROUTE_META.set(route.path, route);

export const ROUTES = [...ROUTE_META.keys()];

/**
 * The URL the host answers 200 for. The bucket serves dist/<route>/index.html
 * at the slashed path and answers the bare one with a redirect, so canonical
 * URLs, the sitemap and links all name the slashed form.
 */
export const servedPath = (route) => (route === "/" ? "/" : `${route}/`);

/**
 * The `<meta name>` recording which route a page was rendered for, read by
 * public/route-guard.js and src/lib/prerenderedRoute.ts.
 */
export const PRERENDERED_ROUTE = "p2party-route";

/**
 * The not-found page. It is rendered at an address no route matches and
 * written to 404.html, the file the bucket's error document should name. Its
 * route marker, "*", says the markup fits any unknown address.
 */
export const NOT_FOUND = {
  render: "/404",
  file: "404.html",
  route: "*",
  title: "Page not found · p2party",
  description: "There is no page at this address on p2party.com.",
};

/**
 * The attribute every not-found view puts on its `<main>`, so the build can
 * tell a page from a "Page not found" rendered at a route's address. Matches
 * NOT_FOUND_VIEW in src/lib/prerenderedRoute.ts.
 */
export const NOT_FOUND_VIEW = "data-not-found";

/**
 * Why a route's server-rendered markup cannot be published, or null when it
 * can. A route that renders nothing is a broken build; one that renders a
 * not-found view would publish an indexable "Page not found" with a canonical
 * URL, because the route table and the app disagree about what exists. The
 * not-found page itself passes `{ notFound: true }` and must be that view.
 */
export const renderFailure = (route, html, { notFound = false } = {}) => {
  const isNotFound = new RegExp(
    `<main\\b[^>]*\\s${NOT_FOUND_VIEW}[\\s=>]`,
    "u",
  ).test(html);
  if (isNotFound && !notFound)
    return `${route} renders the not-found view; the app has no page for it`;
  if (notFound && !isNotFound)
    return `${route} should render the not-found view and renders a page`;
  const text = html
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (text.length < 200) return `${route} rendered only ${text.length} chars`;
  return null;
};

/** The wallet is a separate first-party document with its own restricted CSP. */
export const WALLET_ROUTE = "/wallet";
