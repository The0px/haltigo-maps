self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const opened = clients.find((client) => new URL(client.url).origin === self.location.origin)
      return opened ? opened.focus() : self.clients.openWindow('/')
    }),
  )
})
