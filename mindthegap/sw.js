const version = 'mindthegap-v31'
const shell = ['./', 'app.js', 'pull.js', 'reorder.js', 'style.css', 'nunito.woff2', 'icon.svg', '192.png', '512.png', 'manifest.webmanifest']
  .map(path => new URL(path,self.registration.scope).pathname)
self.addEventListener('install', event => {
  self.skipWaiting()
  // Bypass the HTTP cache, or a new version could permanently store old files.
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll(shell.map(path => new Request(path,{cache:'reload'})))))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('mindthegap-') && key !== version)
    .map(key => caches.delete(key)))))
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== location.origin || !shell.includes(url.pathname) || event.request.method !== 'GET') return
  event.respondWith(caches.open(version)
    .then(cache => cache.match(url.pathname))
    .then(cached => cached ?? fetch(event.request)))
})
