const CACHE = 'fma-stundenzettel-v28';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=28',
  './manifest.webmanifest',
  './fonts/inter-latin.woff2',
  './icons/icon-180.png',
  './icons/icon-512.png',
  './icons/icon-180.png?v=28',
  './icons/icon-512.png?v=28',
  './js/app.js?v=28',
  './js/constants.js?v=28',
  './js/dateutil.js?v=28',
  './js/db.js?v=28',
  './js/settings.js?v=28',
  './js/timecalc.js?v=28',
  './js/pdf.js?v=28',
  './js/backup.js?v=28',
  './js/share.js?v=28',
  './js/notify.js?v=28',
  './js/data/schedules.js?v=28',
  './js/data/holidays.js?v=28',
  './js/views/calendar.js?v=28',
  './js/views/settings.js?v=28',
  './js/views/overview.js?v=28',
  './vendor/jspdf.umd.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const misses = [];
      await Promise.all(
        ASSETS.map(async (url) => {
          const res = await fetch(url, { cache: 'reload' });
          if (!res.ok) {
            misses.push(url);
            return;
          }
          await cache.put(url, res);
        }),
      );
      if (misses.length) throw new Error(`Offline-Cache unvollständig: ${misses.join(', ')}`);
      await self.skipWaiting();
    }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) return client.navigate(target);
          return undefined;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached =
          (await caches.match(req)) || (await caches.match(req, { ignoreSearch: true }));
        if (cached) return cached;
        if (req.mode === 'navigate' || req.destination === 'document') {
          return (await caches.match('./index.html')) || (await caches.match('./'));
        }
        return Response.error();
      }),
  );
});
