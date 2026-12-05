const CACHE = 'pai-v3';
const SHELL = ['/', '/index.html', '/dashboard.html', '/login.html',
  '/assets/pai-logo.svg', '/assets/icon-192.png', '/assets/icon-512.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL).catch(()=>{})));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // never cache API / function calls
  if (url.pathname.includes('/.netlify/') || url.hostname.includes('supabase') || url.hostname.includes('anthropic')) return;
  // HTML: network-first (always fresh when online, falls back to cache offline)
  if (req.mode === 'navigate' || (req.headers.get('accept')||'').includes('text/html')) {
    e.respondWith(fetch(req).then(r => { const c=r.clone(); caches.open(CACHE).then(ca=>ca.put(req,c)); return r; }).catch(()=>caches.match(req).then(m=>m||caches.match('/dashboard.html'))));
    return;
  }
  // assets: cache-first
  e.respondWith(caches.match(req).then(m => m || fetch(req).then(r => { const c=r.clone(); caches.open(CACHE).then(ca=>ca.put(req,c)); return r; })));
});
