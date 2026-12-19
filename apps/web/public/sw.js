// Service worker : rend le site installable et affiche une page de secours
// quand il n'y a pas de réseau. Les données (/api) ne sont jamais mises en cache.
const CACHE = 'sylla-v5';
const HORS_LIGNE = '/hors-ligne.html';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([HORS_LIGNE, '/icones/icone-ferme-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match(HORS_LIGNE)));
  }
});

// Notifications de l'équipe (nouvelle commande, essai…)
self.addEventListener('push', (e) => {
  let n = { titre: 'Sylla Ferme', corps: '', url: '/gestion', tag: undefined };
  try {
    n = { ...n, ...e.data.json() };
  } catch {
    if (e.data) n.corps = e.data.text();
  }
  e.waitUntil(
    self.registration.showNotification(n.titre, {
      body: n.corps,
      icon: '/icones/icone-gestion-192.png',
      // Android n'utilise que la transparence du badge : il faut une silhouette blanche sur fond transparent.
      badge: '/icones/badge-notification-96.png',
      tag: n.tag,
      data: { url: n.url },
      vibrate: [200, 100, 200],
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/gestion', self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
      const gestion = new URL(url).pathname.startsWith('/gestion');
      const ouverte = fenetres.find((f) => new URL(f.url).pathname.startsWith('/gestion') === gestion);
      if (ouverte) return ouverte.navigate(url).then((f) => (f || ouverte).focus());
      return self.clients.openWindow(url);
    }),
  );
});
