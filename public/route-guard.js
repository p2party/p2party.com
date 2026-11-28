// Hide a prerendered page's content until the app has rendered, when the page
// was rendered for a different address.
//
// The host answers an address it has no file for with a 404 and the landing
// page's bytes. Without this, the landing page is painted first and replaced
// by "Page not found" only once the app's module script has run.
//
// This runs from <head>, after the route marker and before the body is parsed,
// so it acts before first paint. It only marks <html>; the stylesheet hides the
// content area and src/main.tsx removes the mark once the right view is on
// screen. It is a file, not an inline script, because the site's
// Content-Security-Policy allows no inline script.
(function () {
  "use strict";
  var marker = document.querySelector('meta[name="p2party-route"]');
  var route = marker ? marker.getAttribute("content") : null;
  // An unrendered shell (development server, native apps) has nothing stale
  // to hide, and 404.html is already the not-found view for any address.
  if (!route || route === "*") return;
  // The bucket serves /protocol/index.html as well as /protocol/; both name
  // the /protocol page (routeOf in src/pages/registry.ts).
  var path = location.pathname.replace(/(^|\/)index\.html$/, "$1");
  if (path.length > 1) path = path.replace(/\/+$/, "");
  if (path !== route)
    document.documentElement.setAttribute("data-route-pending", "");
})();
