// Move a plain-HTTP visit to p2party.com onto HTTPS, keeping the address.
//
// The CDN serves http://p2party.com/… without redirecting, and a page loaded
// over plain HTTP is not a secure context: the browser withholds the Web
// Crypto API the rooms and the wallet need. Until the CDN redirects itself,
// this runs first in every page's <head> and replaces the location with the
// same path, query and fragment on https://p2party.com. The fragment matters:
// it can carry a room invitation, which is never sent to any server.
//
// It does nothing anywhere else: over HTTPS, on localhost or an IP address,
// and inside the native apps (capacitor://, https://localhost). It is a file,
// not an inline script, because the site's Content-Security-Policy allows no
// inline script. A network attacker can strip it from a plain-HTTP response;
// only a redirect at the CDN and HSTS preloading close that.
(function () {
  "use strict";
  if (location.protocol !== "http:") return;
  if (
    location.hostname !== "p2party.com" &&
    location.hostname !== "www.p2party.com"
  )
    return;
  location.replace(
    "https://p2party.com" + location.pathname + location.search + location.hash,
  );
})();
