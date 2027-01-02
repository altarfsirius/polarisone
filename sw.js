/* Polaris One service worker (PWA).
   - App shell is cached so the app opens offline.
   - Only same-origin GET requests are handled. Supabase, Notion proxy, fonts and any other
     cross-origin call go straight to the network and are NEVER cached (no personal data in the cache).
   - Change VERSION on every delivery so users get the new app. */
const VERSION = 'po-50-pwa162';
const SHELL = ['./', './index.html', './supabase.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('po-') && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== self.location.origin) return;
  if (r.mode === 'navigate') {
    /* open instantly from the copy kept on the device; fetch the newest copy quietly in the background */
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = (await cache.match('./index.html')) || (await cache.match('./'));
      const refresh = (async () => {
        try {
          const res = await fetch('./index.html', { cache: 'no-cache' });
          if (res && res.ok) {
            const old = hit && (hit.headers.get('etag') || hit.headers.get('last-modified') || '');
            const nw = res.headers.get('etag') || res.headers.get('last-modified') || '';
            await cache.put('./index.html', res.clone());
            if (hit && nw && old !== nw) {
              const cl = await self.clients.matchAll({ type: 'window' });
              cl.forEach(c => c.postMessage({ po: 'update' }));
            }
            return res;
          }
        } catch (_) {}
        return null;
      })();
      if (hit) { e.waitUntil(refresh); return hit; }
      const res = await refresh;
      return res || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(r);
    const net = fetch(r).then(async res => { if (res && res.ok) (await caches.open(VERSION)).put(r, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response('', { status: 504 });
  })());
});

/* Web Push: show the reminder the server sends, and open the app when it is tapped. */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'Polaris One', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(String(d.title || 'Polaris One').slice(0, 120), {
    body: String(d.body || '').slice(0, 200), tag: d.tag || undefined, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: d.url || './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  let url = self.location.origin + '/';
  try { const u = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope); if (u.origin === self.location.origin) url = u.href; } catch (_) {}
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { try { if (c.navigate) c.navigate(url); } catch (_) {} return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
