/**
 * Runtime-agnostic request handler for the `send-push` Edge Function.
 *
 * Supports two strictly separated, authenticated flows:
 *   1. Server / Supabase Database Webhook (`x-push-secret` header):
 *      Triggered on `INSERT` into `public.notifications`. Checks the recipient's
 *      `notification_prefs`, sends Web Push to all active device subscriptions,
 *      and prunes expired (404/410) subscriptions.
 *   2. Authenticated browser test push (`Authorization: Bearer <jwt>` + `{ action: 'test' }`):
 *      Verifies the caller's JWT and sends a fixed test notification strictly
 *      to the caller's own subscriptions.
 */
import {
  sendWebPush,
  type PushSubscriptionKeys,
  type SendWebPushOptions,
  type SendWebPushResult,
  type VapidConfig,
} from './webpush.ts'

export interface PushNotificationRecord {
  id?: string
  user_id: string
  kind?: string
  title: string
  body?: string | null
  action_url?: string | null
}

export interface PushProfileRow {
  id: string
  notification_prefs: {
    push_enabled?: boolean
    habits?: boolean
    streaks?: boolean
    squads?: boolean
    study_reminders?: boolean
  } | null
}

export interface PushSubscriptionRow extends PushSubscriptionKeys {
  id: string
  user_id: string
}

export interface PushDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createClient: (url: string, key: string, options?: Record<string, unknown>) => any
  getEnv: (key: string) => string | undefined
  sendPush?: (
    subscription: PushSubscriptionKeys,
    payload: unknown,
    vapid: VapidConfig,
    options?: SendWebPushOptions,
  ) => Promise<SendWebPushResult>
  fetchImpl?: typeof fetch
}

const SAFE_ACTION_PREFIXES = [
  '/app',
  '/app/focus',
  '/app/habits',
  '/app/squad',
  '/app/achievements',
  '/app/profile',
  '/app/settings',
]

function sanitizeActionUrl(raw: string | null | undefined): string {
  if (!raw) return '/app'
  const path = raw.split(/[?#]/)[0] ?? ''
  return SAFE_ACTION_PREFIXES.includes(path) ? raw : '/app'
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const left = enc.encode(a)
  const right = enc.encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) {
    diff |= left[i]! ^ right[i]!
  }
  return diff === 0
}

function buildCorsHeaders(req: Request, appUrl: string | undefined): Record<string, string> {
  const normalizedAppUrl = appUrl?.replace(/\/+$/, '')
  const allowed = new Set<string>([
    ...(normalizedAppUrl ? [normalizedAppUrl] : []),
    'https://studentos.co.za',
    'http://localhost:5173',
  ])
  const origin = req.headers.get('origin') ?? ''
  const allowOrigin = allowed.has(origin) ? origin : (normalizedAppUrl ?? 'https://studentos.co.za')
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

function json(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...(extraHeaders ?? {}),
      'Content-Type': 'application/json',
    },
  })
}

function isKindAllowedByPrefs(
  kind: string | undefined,
  prefs: PushProfileRow['notification_prefs'],
): boolean {
  if (!prefs || prefs.push_enabled !== true) return false
  switch (kind) {
    case 'habit':
      return prefs.habits !== false
    case 'streak':
      return prefs.streaks !== false
    case 'squad':
      return prefs.squads !== false
    case 'study':
      return prefs.study_reminders !== false
    default:
      return true
  }
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function urgencyForKind(kind: string | undefined): SendWebPushOptions['urgency'] {
  if (kind === 'streak' || kind === 'squad') return 'high'
  return 'normal'
}

export function createPushHandler(deps: PushDeps) {
  return async function handlePushRequest(req: Request): Promise<Response> {
    const appUrl = deps.getEnv('APP_URL')

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: buildCorsHeaders(req, appUrl) })
    }

    if (req.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405)
    }

    const vapidPublicKey = deps.getEnv('VAPID_PUBLIC_KEY')?.trim()
    const vapidPrivateKey = deps.getEnv('VAPID_PRIVATE_KEY')?.trim()
    const vapidSubject = deps.getEnv('VAPID_SUBJECT')?.trim() || 'mailto:support@studentos.co.za'

    const hasWebhookHeader = req.headers.has('x-push-secret')
    const authHeader = req.headers.get('authorization') ?? ''
    const isBrowserPath = !hasWebhookHeader && authHeader.toLowerCase().startsWith('bearer ')
    const cors = isBrowserPath ? buildCorsHeaders(req, appUrl) : undefined

    if (!vapidPublicKey || !vapidPrivateKey) {
      return json({ error: 'VAPID keys are not configured' }, 503, cors)
    }

    const vapid: VapidConfig = {
      publicKey: vapidPublicKey,
      privateKey: vapidPrivateKey,
      subject: vapidSubject,
    }

    const supabaseUrl = deps.getEnv('SUPABASE_URL') ?? ''
    const supabaseAnonKey = deps.getEnv('SUPABASE_ANON_KEY') ?? ''
    const serviceRoleKey = deps.getEnv('SUPABASE_SERVICE_ROLE_KEY') ?? ''

    const deliver = (
      sub: PushSubscriptionKeys,
      payload: unknown,
      options?: SendWebPushOptions,
    ): Promise<SendWebPushResult> =>
      deps.sendPush
        ? deps.sendPush(sub, payload, vapid, options)
        : sendWebPush(sub, payload, vapid, deps.fetchImpl ?? fetch, options)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async function deliverToUser(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      admin: any,
      userId: string,
      payload: { id: string; title: string; body: string; url: string; kind: string; tag: string },
      urgency: SendWebPushOptions['urgency'],
    ) {
      const { data: subs, error: subsError } = (await admin
        .from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth')
        .eq('user_id', userId)) as {
        data: PushSubscriptionRow[] | null
        error: { message: string } | null
      }

      if (subsError) {
        console.error('[send-push] subscriptions query failed', subsError.message)
        throw new Error('Failed to load subscriptions')
      }

      const list = subs ?? []
      if (list.length === 0) {
        return { total: 0, sent: 0, failed: 0, pruned: 0 }
      }

      let sent = 0
      let failed = 0
      const goneIds: string[] = []

      const results = await Promise.allSettled(
        list.map((sub) =>
          deliver(sub, payload, {
            ttl: 86400,
            urgency,
          }).then((res) => ({ sub, res })),
        ),
      )

      for (const settled of results) {
        if (settled.status === 'rejected') {
          failed += 1
          console.error('[send-push] delivery threw', settled.reason)
          continue
        }
        const { sub, res } = settled.value
        if (res.ok) {
          sent += 1
        } else if (res.gone) {
          goneIds.push(sub.id)
        } else {
          failed += 1
          console.error('[send-push] push endpoint rejected delivery', res.status, res.error)
        }
      }

      if (goneIds.length > 0) {
        const { error: deleteError } = await admin
          .from('push_subscriptions')
          .delete()
          .in('id', goneIds)
        if (deleteError) {
          console.error('[send-push] failed to prune expired subscriptions', deleteError.message)
        }
      }

      return { total: list.length, sent, failed, pruned: goneIds.length }
    }

    // ── Path A: Server / Supabase Database Webhook ──────────────────────────
    if (hasWebhookHeader) {
      const webhookSecret = deps.getEnv('PUSH_WEBHOOK_SECRET')
      if (!webhookSecret) {
        return json({ error: 'PUSH_WEBHOOK_SECRET is not configured' }, 503)
      }

      const provided = req.headers.get('x-push-secret') ?? ''
      if (!timingSafeEqual(provided, webhookSecret)) {
        return json({ error: 'Unauthorized' }, 401)
      }

      let body: Record<string, unknown>
      try {
        body = (await req.json()) as Record<string, unknown>
      } catch {
        return json({ error: 'Invalid JSON payload' }, 400)
      }

      // Supabase Database Webhooks send { type: 'INSERT', table: 'notifications', record: {...} }.
      if (typeof body.type === 'string' && body.type !== 'INSERT') {
        return json({ ok: true, skipped: 'ignored_event', sent: 0 })
      }

      const record = (body.record ?? body.notification) as PushNotificationRecord | undefined
      if (!record || typeof record.user_id !== 'string' || typeof record.title !== 'string') {
        return json({ error: 'Missing notification record' }, 400)
      }

      const admin = deps.createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })

      try {
        const { data: profile, error: profileError } = (await admin
          .from('profiles')
          .select('id, notification_prefs')
          .eq('id', record.user_id)
          .single()) as {
          data: PushProfileRow | null
          error: { message: string } | null
        }

        if (profileError || !profile) {
          return json({ ok: true, skipped: 'profile_not_found', sent: 0 })
        }

        if (!isKindAllowedByPrefs(record.kind, profile.notification_prefs)) {
          return json({ ok: true, skipped: 'disabled_by_prefs', sent: 0 })
        }

        const kind = record.kind ?? 'system'
        const id = record.id ?? crypto.randomUUID()
        const payload = {
          id,
          title: truncate(record.title.trim() || 'StudentOS', 120),
          body: truncate((record.body ?? '').trim(), 280),
          url: sanitizeActionUrl(record.action_url),
          kind,
          tag: id,
        }

        const summary = await deliverToUser(admin, record.user_id, payload, urgencyForKind(kind))
        return json({ ok: true, ...summary })
      } catch (error) {
        console.error('[send-push] webhook handling failed', error)
        return json({ error: 'Internal error' }, 500)
      }
    }

    // ── Path B: Authenticated user test push ────────────────────────────────
    if (isBrowserPath) {
      let body: Record<string, unknown>
      try {
        body = (await req.json()) as Record<string, unknown>
      } catch {
        return json({ error: 'Invalid JSON payload' }, 400, cors)
      }

      if (body.action !== 'test') {
        return json({ error: 'Unsupported action' }, 400, cors)
      }

      const userClient = deps.createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      })

      const {
        data: { user },
        error: authError,
      } = (await userClient.auth.getUser()) as {
        data: { user: { id: string } | null }
        error: { message: string } | null
      }

      if (authError || !user) {
        return json({ error: 'Unauthorized' }, 401, cors)
      }

      const admin = deps.createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })

      try {
        const payload = {
          id: `test-${Date.now()}`,
          title: 'StudentOS',
          body: 'Push notifications are active on this device.',
          url: '/app/settings',
          kind: 'system',
          tag: 'studentos-push-test',
        }

        const summary = await deliverToUser(admin, user.id, payload, 'normal')
        if (summary.total === 0) {
          return json(
            {
              error: 'No push subscription registered for this account. Toggle push notifications off and back on.',
            },
            400,
            cors,
          )
        }

        return json({ ok: true, ...summary }, 200, cors)
      } catch (error) {
        console.error('[send-push] test push failed', error)
        return json({ error: 'Unable to send test notification right now.' }, 500, cors)
      }
    }

    return json({ error: 'Unauthorized' }, 401)
  }
}
