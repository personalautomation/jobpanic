// The phone's app (docs/mobile.md) needs a service worker to be installed, and installed to be in "Share". It keeps
// nothing: every request goes to the companion as it would without it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
