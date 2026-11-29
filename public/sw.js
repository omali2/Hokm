// Minimaler Service Worker: macht Hokm installierbar. Das Spiel selbst läuft nur online, deshalb wird nichts zwischengespeichert.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
