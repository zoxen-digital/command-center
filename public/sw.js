// Command — service worker. Makes the app installable and opens instantly.
// Pages: network first (always fresh data), falls back to cache when offline.
// API calls are never cached.
const CACHE = "command-v4";
const SHELL = ["/icon.svg", "/icons/icon-192.png", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && !res.redirected && url.pathname !== "/login" && (e.request.mode === "navigate" || url.pathname.startsWith("/_next/static") || url.pathname.startsWith("/icons"))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")).then((r) => r || Response.error())),
  );
});

// Push from the server: shown even when the app is closed.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Command", {
    body: d.body || "", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: d.tag, renotify: true, actions: d.actions || [], data: { ...(d.data || {}), url: d.url || "/" },
  }));
});

// Clicking a notification opens / focuses the app.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  if (e.action && e.action.startsWith("water:") && data.trackerId) {
    // "+250 ml" / "+0.5 L" right from the notification
    const add = Number(e.action.slice(6));
    e.waitUntil(
      fetch("/api/streak", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "day", trackerId: data.trackerId, day: data.day, add }) })
        .then((r) => self.registration.showNotification(r.ok ? `💧 +${add >= 1 ? add + " L" : add * 1000 + " ml"} added` : "💧 Could not save. Open the app.", { tag: "water", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", silent: true, data: { url: "/streak" } }))
        .catch(() => {}),
    );
    return;
  }
  const url = (e.notification.data && e.notification.data.url) || "/today";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if ("focus" in c) { c.navigate && c.navigate(url).catch(() => {}); return c.focus(); }
      return self.clients.openWindow(url);
    }),
  );
});
