import { env, isWebPushConfigured } from '@/lib/env'
import { supabase } from '@/lib/supabase'

export type PushSupportState =
  | 'supported'
  | 'ios-install-required'
  | 'unsupported'

/**
 * Converts a URL-safe base64 VAPID public key into the Uint8Array expected by
 * `PushManager.subscribe({ applicationServerKey })`.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const normalized = base64String.trim().replace(/-/g, '+').replace(/_/g, '/')
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4)
  const rawData = atob(normalized + padding)
  const output = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i)
  }
  return output
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /iPad|iPhone|iPod/i.test(ua) || (ua.includes('Mac') && 'ontouchend' in document)
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return Boolean(nav.standalone) || window.matchMedia?.('(display-mode: standalone)').matches
}

export function getPushSupportState(): PushSupportState {
  if (typeof window === 'undefined') return 'unsupported'
  if (isIosDevice() && !isStandalonePwa()) return 'ios-install-required'
  if (
    typeof Notification === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return 'unsupported'
  }
  return 'supported'
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service workers are not supported in this browser.')
  }

  let registration = await navigator.serviceWorker.getRegistration()
  if (!registration) {
    // In production, vite-plugin-pwa registers `/sw.js` (which imports `/push-sw.js`).
    // In local dev (`vite dev`), Workbox is disabled so we register `/push-sw.js` directly.
    registration = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' })
  }

  return navigator.serviceWorker.ready
}

async function persistSubscription(subscription: PushSubscription): Promise<void> {
  if (!supabase) return
  const serialized = subscription.toJSON()
  const endpoint = serialized.endpoint
  const p256dh = serialized.keys?.p256dh
  const auth = serialized.keys?.auth

  if (!endpoint || !p256dh || !auth) {
    throw new Error('Browser returned an incomplete push subscription.')
  }

  const { error } = await supabase.rpc('upsert_push_subscription', {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
  })

  if (error) {
    throw new Error(error.message || 'Unable to save push subscription.')
  }
}

const PUSH_PROMPT_SESSION_PREFIX = 'studentos.push-prompt.dismissed.'

export function wasPushPromptDismissed(userId: string): boolean {
  try {
    return sessionStorage.getItem(`${PUSH_PROMPT_SESSION_PREFIX}${userId}`) === '1'
  } catch {
    return false
  }
}

export function markPushPromptDismissed(userId: string): void {
  try {
    sessionStorage.setItem(`${PUSH_PROMPT_SESSION_PREFIX}${userId}`, '1')
  } catch {
    // Blocked storage must not prevent dismissing the dialog.
  }
}

export function clearPushPromptSession(userId?: string): void {
  try {
    if (userId) {
      sessionStorage.removeItem(`${PUSH_PROMPT_SESSION_PREFIX}${userId}`)
      return
    }
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(PUSH_PROMPT_SESSION_PREFIX)) {
        sessionStorage.removeItem(key)
      }
    }
  } catch {
    // Ignore storage errors.
  }
}

export const pushService = {
  isConfigured: isWebPushConfigured,

  async getCurrentSubscription(): Promise<PushSubscription | null> {
    if (getPushSupportState() !== 'supported') return null
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return null
    return registration.pushManager.getSubscription()
  },

  /**
   * Requests browser permission (if needed), subscribes this device via Web Push
   * VAPID, and stores the subscription in Supabase (`push_subscriptions`).
   */
  async subscribeCurrentDevice(): Promise<PushSubscription> {
    if (!supabase || !env.vapidPublicKey) {
      throw new Error('Web Push is not configured for this environment.')
    }

    const support = getPushSupportState()
    if (support === 'ios-install-required') {
      throw new Error('Add StudentOS to your Home Screen first to enable push notifications on iOS.')
    }
    if (support !== 'supported') {
      throw new Error('Push notifications are not supported in this browser.')
    }

    let permission = Notification.permission
    if (permission === 'default') {
      permission = await Notification.requestPermission()
    }
    if (permission !== 'granted') {
      throw new Error('Notifications are blocked — allow them in your browser site settings.')
    }

    const registration = await ensureServiceWorkerRegistration()
    let subscription = await registration.pushManager.getSubscription()

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey),
      })
    }

    await persistSubscription(subscription)
    return subscription
  },

  /**
   * Silently ensures an existing granted device stays registered in Supabase
   * (handles browser subscription rotation or enabling push on another device).
   */
  async syncSubscriptionIfGranted(): Promise<void> {
    if (!supabase || !env.vapidPublicKey) return
    if (getPushSupportState() !== 'supported') return
    if (Notification.permission !== 'granted') return

    const registration = await ensureServiceWorkerRegistration()
    let subscription = await registration.pushManager.getSubscription()
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey),
      })
    }
    await persistSubscription(subscription)
  },

  /**
   * Removes this device's push subscription from Supabase and unsubscribes
   * the browser PushManager.
   */
  async unsubscribeCurrentDevice(): Promise<void> {
    const subscription = await pushService.getCurrentSubscription()
    if (!subscription) return

    if (supabase) {
      await supabase
        .rpc('remove_push_subscription', { p_endpoint: subscription.endpoint })
        .then(({ error }) => {
          if (error) console.error('[push] failed to remove subscription row', error.message)
        })
    }

    try {
      await subscription.unsubscribe()
    } catch {
      // Ignore browser unsubscribe failures after DB cleanup.
    }
  },

  /**
   * Detaches this browser endpoint from the outgoing user's Supabase account
   * on sign-out so shared devices never leak notifications across accounts.
   */
  async detachOnSignOut(): Promise<void> {
    if (!supabase) return
    const subscription = await pushService.getCurrentSubscription().catch(() => null)
    if (!subscription) return
    await supabase
      .rpc('remove_push_subscription', { p_endpoint: subscription.endpoint })
      .then(() => undefined, () => undefined)
  },

  /**
   * Triggers the `send-push` Edge Function to deliver a real Web Push test
   * notification to the signed-in user's subscribed devices.
   */
  async sendTestPush(): Promise<{ sent: number; failed: number; pruned: number }> {
    if (!supabase) {
      throw new Error('Test push requires a Supabase connection.')
    }

    const { data, error } = await supabase.functions.invoke('send-push', {
      body: { action: 'test' },
    })

    if (error) {
      throw new Error(error.message || 'Unable to send test notification.')
    }

    const result = data as { ok?: boolean; error?: string; sent?: number; failed?: number; pruned?: number } | null
    if (!result || result.error) {
      throw new Error(result?.error || 'Unable to send test notification.')
    }

    return {
      sent: result.sent ?? 0,
      failed: result.failed ?? 0,
      pruned: result.pruned ?? 0,
    }
  },
}
