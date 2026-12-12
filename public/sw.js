/*
 * Retired. An earlier version of Parlance cached the app for offline use.
 * This file replaces that service worker: it clears the old cache and removes
 * itself, so browsers that still have it always load the current app.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key);
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
    })(),
  );
});
