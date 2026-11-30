// Service Worker: hält die App-Dateien offline verfügbar. Anwendungsdaten liegen ausschliesslich in IndexedDB.
const CACHE = 'hwa-2.2.0-2026-11-30T11:14:59.007Z';
const SHELL = ['./', './index.html', './app.js', './app.css', './icon.svg', './manifest.webmanifest', './logo.png', './fonts/DMSans.woff', './fonts/DMSans-Italic.woff', './pdf.worker.min.mjs', './chunks/chunk-AUDU62DD.js', './chunks/chunk-PU3PD5JQ.js', './chunks/chunk-XJGRPJOY.js', './chunks/chunk-XSL2D673.js', './chunks/pdf-3PSAOHRN.js', './chunks/pdf.min-J5CJKFCH.js', './chunks/repo-6NBIJJOT.js'];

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
