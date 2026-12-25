/* global self, clients */
/**
 * StudentOS Web Push Service Worker handlers.
 *
 * Loaded inside the Workbox-generated `/sw.js` via `workbox.importScripts`
 * in production builds, and registered directly during local `vite dev`
 * (where `vite-plugin-pwa` leaves Workbox disabled).
 */

const SAFE_PATH_PREFIXES = [
  '/app',
  '/app/focus',
  '/app/habits',
  '/app/squad',
  '/app/achievements',
  '/app/profile',
  '/app/settings',
]

function sanitizeTargetPath(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return '/app'
  const pathOnly = raw.split(/[?#]/)[0] || ''
  return SAFE_PATH_PREFIXES.includes(pathOnly) ? raw : '/app'
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'StudentOS',
    body: 'You have a new notification.',
    url: '/app',
    tag: undefined,
  }

  if (event.data) {
    try {
      const parsed = event.data.json()
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : 'StudentOS',
          body: typeof parsed.body === 'string' ? parsed.body : '',
          url: sanitizeTargetPath(parsed.url),
          tag: typeof parsed.tag === 'string' ? parsed.tag : undefined,
        }
      }
    } catch {
      const text = event.data.text()
      if (text) payload.body = text
    }
  }

  const options = {
    body: payload.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: payload.url },
    ...(payload.tag ? { tag: payload.tag } : {}),
  }

  event.waitUntil(self.registration.showNotification(payload.title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const rawUrl = event.notification?.data?.url
  const targetPath = sanitizeTargetPath(rawUrl)
  const targetUrl = new URL(targetPath, self.location.origin).href

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if (client.url !== targetUrl && 'navigate' in client) {
            try {
              await client.navigate(targetUrl)
            } catch {
              // Ignore navigation errors on locked tabs and still focus.
            }
          }
          return client.focus()
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl)
      }
      return undefined
    }),
  )
})
