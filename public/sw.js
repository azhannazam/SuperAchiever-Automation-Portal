/*
 * SuperAchiever service worker: lets the portal install as an app and open quickly.
 * - Pages: always try the network first, so agents see fresh data; fall back to the
 *   saved app shell only when offline.
 * - Built files under /assets/ have unique names per release, so they are served
 *   from the cache once downloaded.
 * - Supabase and the upload backend are on other origins and are never cached.
 */
const VERSION = "sa-v1";
const SHELL = "/index.html";
// Each release adds new file names, so keep only the most recent build files.
const MAX_ENTRIES = 120;

async function trim(cache) {
  const keys = await cache.keys();
  for (const req of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
    if (!req.url.endsWith(SHELL)) await cache.delete(req);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.add(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Only an HTML page may replace the saved app shell (not a PDF opened in a tab).
          const html = (res.headers.get("content-type") || "").includes("text/html");
          if (res.ok && html) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(SHELL, copy)); }
          return res;
        })
        .catch(() => caches.match(SHELL).then((r) => r || Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy).then(() => trim(c))); }
        return res;
      })),
    );
  }
});
