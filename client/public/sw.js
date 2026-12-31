// Hexodus service worker. The build fills in the version and the file list (tools/sw-precache.ts).
const VERSION = '__VERSION__'
const FILES = [] /* __PRECACHE__ */
const PREFIX = 'hexodus-'
const CACHE = PREFIX + VERSION

self.addEventListener('install', (event) => {
  // cache: 'reload' goes past the HTTP cache, so a new version never stores old bytes; what lies in assets/ carries its
  // content in its name and need not be fetched twice
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(['./', ...FILES].map((f) => (f.startsWith('assets/') ? f : new Request(f, { cache: 'reload' })))))
      .then(() => (self.registration.active ? undefined : self.skipWaiting())),
  )
})
self.addEventListener('message', (event) => {
  if (event.data && event.data.t === 'skipWaiting') event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('/ws')) return
  if (request.mode === 'navigate') {
    // the page from the network first, so that a deploy shows at once; stored copies only offline
    event.respondWith(
      fetch(request).catch(async () => {
        const c = await caches.open(CACHE)
        return (await c.match(request, { ignoreSearch: true, ignoreVary: true })) ?? (await c.match('./', { ignoreVary: true })) ?? Response.error()
      }),
    )
    return
  }
  event.respondWith(caches.open(CACHE).then((c) => c.match(request, { ignoreVary: true })).then((hit) => hit ?? fetch(request)))
})
