// SameMove service worker: web push only. No fetch handler, so nothing is cached.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const sameOriginPath = (url) =>
  typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "/inbox";

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "SameMove";
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body: data.body || "",
        icon: data.icon || "/icon",
        badge: data.badge,
        tag: data.tag,
        renotify: Boolean(data.tag),
        data: { url: sameOriginPath(data.url) },
      }),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) => clients.forEach((c) => c.postMessage({ type: "samemove-refresh" }))),
      // Home Screen icon badge on iPhone (16.4+) and installed desktop apps.
      typeof data.count === "number" && self.navigator.setAppBadge
        ? self.navigator.setAppBadge(data.count).catch(() => undefined)
        : Promise.resolve(),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(sameOriginPath(event.notification.data && event.notification.data.url), self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const client = clients.find((c) => new URL(c.url).origin === target.origin);
      if (client) {
        await client.focus();
        if ("navigate" in client) return client.navigate(target.href).catch(() => self.clients.openWindow(target.href));
        return undefined;
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
