// Offline + "Share → Squish". Bump VERSION when shipping changes to the codecs in vendor/.
const VERSION = 'squish-v1';
const SHELL = ['./', 'app.js', 'squish.js', 'codec.worker.js', 'theme.js', 'manifest.webmanifest', 'brand/favicon.svg', 'brand/icon-192.png', 'vendor/nunito.woff2'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'squish-share').map(k => caches.delete(k)))).then(() => self.clients.claim())
));

async function fresh(req) { // network first so updates show at once; the copy is for offline
  const res = await fetch(req);
  if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
  return res;
}
async function share(req) { // the OS share sheet posts files here; park them for the page to pick up
  const data = await req.formData(), cache = await caches.open('squish-share');
  let i = 0;
  for (const f of data.getAll('images')) {
    if (f instanceof File) await cache.put(`shared/${Date.now()}-${i++}`, new Response(f, { headers: { 'content-type': f.type, 'x-name': encodeURIComponent(f.name) } }));
  }
  return Response.redirect('./?share', 303);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) return e.respondWith(share(e.request));
  if (e.request.method !== 'GET') return;
  if (url.pathname.includes('/vendor/')) { // pinned codecs: cache first, fetched the first time a format is used
    e.respondWith(caches.match(e.request).then(r => r || fresh(e.request)));
  } else {
    e.respondWith(fresh(e.request).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
