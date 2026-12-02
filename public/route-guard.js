// Hide a prerendered page's content until the app has rendered, when the page
// was rendered for a different address.
//
// Production serves its own 404 document. If an alternate static host falls
// back to another page, mark that content until the app resolves the route.
// This deferred guard leaves the initial paint of canonical pages unblocked.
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
