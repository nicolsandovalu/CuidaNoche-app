// Caché del shell para abrir sin red. Subir VERSION al cambiar cualquier archivo del shell.
const VERSION = 'cuidanoche-v12';
const SHELL = [
  './', './index.html', './estilos.css', './app.js', './ble.js', './protocolo.js', './historial.js',
  './formato.js', './ordenes.js', './simulador.js', './interprete.js', './voz.js', './asistente.js', './textos.js',
  './manifest.webmanifest', './icono-192.png', './icono-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Red primero (siempre la versión nueva si hay conexión); caché si no hay red.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((resp) => {
        if (resp.ok) {
          const copia = resp.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copia));
        }
        return resp;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
