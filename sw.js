/* Error Explanation Assistant service worker: network first, cached copy of the site when offline.
 * Large runtimes (Pyodide, the Java compiler) and API calls are never cached here. */
const CACHE = 'eea-v2';
const ASSETS = [
  './', './index.html', './program.html', './about.html', './manifest.webmanifest',
  './assets/css/style.css', './assets/img/icon.svg',
  './assets/js/common.js', './assets/js/program.js', './assets/js/examples.js', './assets/js/runtime.js', './assets/js/explain.js',
  './assets/js/runners/java-harness.js', './assets/js/runners/python-worker.js', './assets/js/runners/js-worker.js',
  './assets/js/engine/core.js', './assets/js/engine/python.js', './assets/js/engine/javascript.js',
  './assets/js/engine/java.js', './assets/js/engine/cpp.js', './assets/js/engine/css.js', './assets/js/engine/html.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/vendor/') || url.pathname.includes('/assets/vendor/') || req.headers.has('range')) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
