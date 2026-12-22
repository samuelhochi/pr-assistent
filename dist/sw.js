// Service Worker: hält die App-Dateien offline verfügbar. Anwendungsdaten liegen ausschliesslich in IndexedDB.
const CACHE = 'hwa-2.5.1-2026-12-22T12:36:39.883Z';
const SHELL = ['./', './index.html', './app.js', './app.css', './icon.svg', './manifest.webmanifest', './logo.png', './fonts/DMSans.woff', './fonts/DMSans-Italic.woff', './pdf.worker.min.mjs', './chunks/chunk-DY2WVFCO.js', './chunks/chunk-NRCK44IA.js', './chunks/chunk-XSL2D673.js', './chunks/chunk-ZOHGPTTD.js', './chunks/pdf-MBYSVRK5.js', './chunks/pdf.min-J5CJKFCH.js', './chunks/repo-UQUXKDOZ.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Nur eigene Dateien cachen; Aufrufe an den lokalen Helfer (/api) nie.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});
