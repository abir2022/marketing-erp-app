/* AR MMS service worker: makes the MMS installable and shows a clear page when there is no internet.
   It keeps ONE file, offline.html. Pages, scripts and data are never stored: they always come from the
   network, so a new version reaches everyone at once and no business data stays in this cache.
   Changed offline.html? Raise the number in KEEP. */
const KEEP = 'mms-offline-1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(KEEP).then(c => c.add(new Request('offline.html', { cache: 'reload' }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('mms-offline-') && k !== KEEP) await caches.delete(k);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});
/* only opening a page is handled; every other request goes straight to the network, untouched */
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate' || e.request.method !== 'GET') return;
  e.respondWith((async () => {
    try { return (await e.preloadResponse) || (await fetch(e.request)); }
    catch (err) { return (await caches.match('offline.html')) || Response.error(); }
  })());
});
