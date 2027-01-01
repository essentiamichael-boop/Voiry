// App-shell cache only; API responses are never cached. Bump the version when files change.
const V = 'voiry-v22';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/tokens.css', 'css/app.css', 'js/app.js', 'js/select.js', 'js/store.js', 'js/recorder.js', 'js/services/reminders-service.js', 'js/services/remind-bridge.js', 'js/services/voice-command-service.js', 'assets/icons/192.png', 'assets/icons/512.png', 'assets/fonts/urbanist.woff2', 'assets/fonts/caveat.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))));
