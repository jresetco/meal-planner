/**
 * Served in place of sw.js while OFFLINE_WORKER is "off": removes everything the
 * worker kept, and the worker itself. Browsers fetch it when a page is opened.
 */
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith('meal-planner-')).map(name => caches.delete(name)))
    await self.registration.unregister()
  })())
})
