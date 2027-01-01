const CACHE_NAME = "vibechat-static-v3";
const PROTECTED_PREFIXES = ["/api", "/chat", "/admin", "/media"];
const STATIC_FILES = new Set([
  "/icon-192.png",
  "/icon-512.png",
  "/icon.svg",
  "/apple-touch-icon.png",
  "/manifest.webmanifest",
]);

function isProtectedPath(pathname) {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isCacheableStaticAsset(pathname) {
  return pathname.startsWith("/_next/static/") || STATIC_FILES.has(pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(Array.from(STATIC_FILES)))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.headers.has("authorization")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isProtectedPath(url.pathname)) return;
  if (!isCacheableStaticAsset(url.pathname)) return;

  // Use network-first for /_next/static/ so updated dev HMR or live deploys never serve stale chunks.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && !response.headers.has("set-cookie") && !response.headers.has("authorization")) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request)),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (!response || !response.ok) return response;
          if (response.headers.has("set-cookie") || response.headers.has("authorization")) {
            return response;
          }
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          return response;
        }),
    ),
  );
});

self.addEventListener("push", (event) => {
  let conversationId = "";
  let kind = "message";
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed.conversationId === "string") {
        conversationId = parsed.conversationId.trim().slice(0, 64);
      }
      if (parsed && parsed.kind === "media") {
        kind = "media";
      }
    }
  } catch {
    // Ignore malformed push payloads; never render raw message text
  }

  const bodyText = kind === "media" ? "New media" : "New message";
  const tag = conversationId ? `msg-${conversationId}` : "vibechat-msg";
  event.waitUntil(
    self.registration.showNotification("VibeChat", {
      body: bodyText,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag,
      renotify: true,
      vibrate: [120, 60, 120],
      data: { url: "/chat", conversationId: conversationId || undefined },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = "/chat";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client && client.url.startsWith(self.location.origin)) {
          if ("navigate" in client) {
            void client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
