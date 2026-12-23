/** Registers the service worker in production builds (installable app, faster repeat visits). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => { /* the site still works without it */ });
  });
}

/**
 * After a new release, an open tab may ask for a page file that no longer exists.
 * Reload once to pick up the new version instead of showing a blank screen.
 */
export function reloadOnStaleChunk(): void {
  window.addEventListener("vite:preloadError", (event) => {
    const key = "sa-chunk-reload";
    if (sessionStorage.getItem(key)) return;   // already tried: let the error surface
    sessionStorage.setItem(key, "1");
    event.preventDefault();
    window.location.reload();
  });
  window.addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("sa-chunk-reload"), 10000));
}
