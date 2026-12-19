/* KrishiFlow service worker (hand-written, no build plugin).
 *  - App shell / static files: network-first, falling back to the cache when offline. (Network-first so developers and
 *    users always get the newest build when online.)
 *  - API: ONLY the signed-in operator's own job list (/api/v1/fieldwork/jobs/?u=<userId>) is cached, network-first.
 *    Manager, finance and every other API response is never cached. The user id is part of the cache key, and the whole
 *    API cache is cleared on logout / account switch (message CLEAR_API_CACHE).
 */
const SHELL = 'kf-shell-v1'
const API = 'kf-api-v1'
const JOBS_PATH = /^\/api\/v1\/fieldwork\/jobs\/(\d+\/)?$/

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, API].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'CLEAR_API_CACHE') event.waitUntil(caches.delete(API))
})

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName)
  try {
    const response = await fetch(request)
    if (response.ok && response.type !== 'opaque') cache.put(request, response.clone())
    return response
  } catch (err) {
    const hit = await cache.match(request)
    if (hit) return hit
    if (fallbackUrl) { const shell = await cache.match(fallbackUrl); if (shell) return shell }
    throw err
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith('/api/')) {
    // Cache only the operator's own job data, and only when it carries the user key.
    if (JOBS_PATH.test(url.pathname) && url.searchParams.get('u')) event.respondWith(networkFirst(request, API))
    return
  }
  if (url.pathname.startsWith('/media/') || url.pathname.startsWith('/admin')) return
  // Page navigations fall back to the cached app shell so /operator opens offline.
  if (request.mode === 'navigate') event.respondWith(networkFirst(request, SHELL, '/'))
  else event.respondWith(networkFirst(request, SHELL))
})
