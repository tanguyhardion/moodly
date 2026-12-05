// Imported into the generated service worker (see `pwa.workbox.importScripts` in nuxt.config.ts).
self.addEventListener("push", (event) => {
  const { title = "Moodly", body = "", url = "", tag } = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      // Repeated reminders share a tag: each replaces the previous one instead of piling up,
      // and `renotify` makes the replacement buzz again rather than updating silently
      ...(tag && { tag, renotify: true }),
      // Desktop browsers keep it on screen until it is dealt with instead of fading out
      requireInteraction: !!tag,
      icon: "pwa-192x192.png",
      // Android shows only this image's transparency in the status bar, so it must be a
      // white silhouette on a transparent background (an opaque icon becomes a white square)
      badge: "notification-badge.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "", self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      if (!open) return self.clients.openWindow(target);
      // A notification about a given day (e.g. `?date=`) moves the open app there; others just focus it
      if (event.notification.data?.url && open.url !== target && "navigate" in open) {
        return open.navigate(target).then((client) => (client ?? open).focus());
      }
      return open.focus();
    }),
  );
});
