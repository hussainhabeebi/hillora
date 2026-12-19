/* Hillora Tales service worker: makes the site installable and usable offline.
   Bump VERSION whenever index.html, styles.css, app.js or data.js change.
   Stays and rates edited in the admin panel (/api/site) update on their own. */
var VERSION = "v2";
var SHELL = "hillora-shell-" + VERSION;
var PHOTOS = "hillora-photos-v1";
var PHOTO_LIMIT = 60;

var SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./data.js",
  "./manifest.webmanifest",
  "./assets/logo.png",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(SHELL_FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== SHELL && k !== PHOTOS; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function trim(cache) {
  cache.keys().then(function (keys) {
    if (keys.length > PHOTO_LIMIT) cache.delete(keys[0]).then(function () { trim(cache); });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  var own = url.origin === location.origin;

  // Never touch the admin panel, the backend API (except public site content), videos or range requests.
  if (own && (url.pathname.indexOf("/admin") === 0 || (url.pathname.indexOf("/api/") === 0 && url.pathname !== "/api/site"))) return;
  if (req.headers.has("range") || /\.(mp4|webm|mov)$/i.test(url.pathname)) return;

  // Public site content (stays, rates): network first, last copy when offline.
  if (own && url.pathname === "/api/site") {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res.ok) { var copy = res.clone(); caches.open(SHELL).then(function (c) { c.put(req, copy); }); }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) { return hit || Response.error(); });
      })
    );
    return;
  }

  // Pages: network first so guests see the latest rates; cached copy when offline.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res.ok) { var copy = res.clone(); caches.open(SHELL).then(function (c) { c.put("./index.html", copy); }); }
        return res;
      }).catch(function () {
        return caches.match("./index.html", { ignoreSearch: true });
      })
    );
    return;
  }

  // Stay photos (assets/stays, uploads, Google Drive) go to the size-limited photo cache below.
  var stayPhoto = own && (url.pathname.indexOf("/uploads/") === 0 || url.pathname.indexOf("/assets/stays/") === 0);

  // Own files: serve from cache at once, refresh in the background.
  if (own && !stayPhoto) {
    e.respondWith(
      caches.open(SHELL).then(function (c) {
        return c.match(req, { ignoreSearch: true }).then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res.status === 200) c.put(req, res.clone());
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }

  // Stay photos: keep the ones already seen for offline browsing.
  if (stayPhoto || /(^|\.)drive\.google\.com$|googleusercontent\.com$/.test(url.hostname)) {
    e.respondWith(
      caches.open(PHOTOS).then(function (c) {
        return c.match(req).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) {
            if (res.status === 200 || res.type === "opaque") { c.put(req, res.clone()); trim(c); }
            return res;
          });
        });
      })
    );
  }
});
