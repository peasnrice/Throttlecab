/* Network first, so updates show up straight away; the cache is only for offline use. */
const C = 'throttle-v26';
const FILES = ['./', 'fr/', 'fr/strings.js?v=26', 'fr/preview.webp?v=2', 'app.css?v=26', 'app.js?v=26', 'sounds.js?v=26', 'preview.webp?v=2', 'manifest.webmanifest', 'icon.svg', 'icons/icon-192.png',
  ...['crossing-bell', 'diesel-horn', 'steam-whistle', 'steam-locomotive', 'air-brakes', 'couplers', 'conductor', 'sleigh-bells'].map(n => `sounds/${n}.wav`)];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('throttle-') && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  const url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== location.origin || /^\/(api\/|stats)/.test(url.pathname)) return;
  e.respondWith(fetch(r).then(res => {
    if (res.status === 200 && !res.redirected){ const copy = res.clone(); e.waitUntil(caches.open(C).then(c => c.put(r, copy))); }
    return res;
  }).catch(async () => await caches.match(r, { ignoreSearch:true }) || (r.mode === 'navigate' && await caches.match(url.pathname.startsWith('/fr') ? '/fr/' : '/')) || Response.error()));
});
