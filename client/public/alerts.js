self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Keep all private content behind Access. Only this generic offline screen is local.
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.mode !== 'navigate' || new URL(request.url).pathname !== '/') return
  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(
          `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MyTEC hors connexion</title><style>
    body{margin:0;display:grid;place-items:center;min-height:100dvh;color:#17191e;font:16px/1.5 system-ui;text-align:center}
    main{max-width:23em;padding:1.5em}h1{font-size:24px;letter-spacing:-.04em}
    a{display:inline-block;background:#ffce28;color:inherit;text-decoration:none;padding:12px 26px;border-radius:16px;font-weight:650}
    </style><main><h1>MyTEC hors connexion</h1><p>Reconnecte-toi à Internet pour retrouver le direct et les alertes.</p><a href="/">Réessayer</a></main></html>`,
          {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          },
        ),
    ),
  )
})

// The encrypted push contains the complete message. No open tab, GPS reading or
// authenticated API call is needed when Android wakes this worker.
self.addEventListener('push', (event) => {
  let payload
  try {
    payload = event.data?.json()
  } catch {
    /* use a visible fallback */
  }
  const test = payload?.test === true
  event.waitUntil(
    self.registration.showNotification(payload?.title || 'MyTEC', {
      body: payload?.body || 'Ouvre MyTEC pour consulter ton trajet.',
      icon: '/icon-192.png',
      badge: '/badge.png',
      tag: test ? 'mytec-test' : 'mytec-stop',
      renotify: true,
      lang: 'fr-BE',
      vibrate: payload?.arrival ? [300, 150, 300] : [160],
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const opened = clients.find((client) => new URL(client.url).origin === self.location.origin)
      return opened ? opened.focus() : self.clients.openWindow('/')
    }),
  )
})
