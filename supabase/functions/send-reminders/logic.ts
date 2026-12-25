/**
 * Runtime-agnostic request handler for the `send-reminders` Edge Function.
 *
 * Kept free of Deno globals and `import.meta.main` so Vitest and `tsc -b` can
 * typecheck and unit-test the exact production logic directly.
 */

export interface ReminderProfileRow {
  id: string
  timezone: string | null
  current_streak: number | null
  last_active_date: string | null
  notification_prefs: { streaks?: boolean; habits?: boolean } | null
}

export interface ReminderHabitRow {
  id: string
  user_id: string
  name: string
  target_count: number | null
}

export interface ReminderHabitLogRow {
  user_id: string
  habit_id: string
  log_date: string
  count: number | null
}

export interface ReminderNotificationRow {
  user_id: string
  kind: string
  action_url: string | null
}

export interface RemindersDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createClient: (url: string, key: string) => any
  getEnv: (key: string) => string | undefined
  now?: () => Date
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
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

function dateInTimezone(now: Date, tz: string): { dateKey: string; hour: number } {
  try {
    const dateKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now)
    const hour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        hour12: false,
      }).format(now),
    )
    return { dateKey, hour }
  } catch {
    return { dateKey: now.toISOString().slice(0, 10), hour: now.getUTCHours() }
  }
}

export function createRemindersHandler(deps: RemindersDeps) {
  return async function handleRemindersRequest(req: Request): Promise<Response> {
    if (req.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405)
    }

    const cronSecret = deps.getEnv('CRON_SECRET')
    if (!cronSecret) {
      return json({ error: 'CRON_SECRET is not configured' }, 503)
    }

    const provided = req.headers.get('x-cron-secret') ?? ''
    if (!timingSafeEqual(provided, cronSecret)) {
      return json({ error: 'Unauthorized' }, 401)
    }

    const supabaseUrl = deps.getEnv('SUPABASE_URL') ?? ''
    const serviceRoleKey = deps.getEnv('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const admin = deps.createClient(supabaseUrl, serviceRoleKey)
    const now = deps.now ? deps.now() : new Date()
    const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()

    try {
      const { data: profiles, error: profilesError } = (await admin
        .from('profiles')
        .select('id, timezone, current_streak, last_active_date, notification_prefs')) as {
        data: ReminderProfileRow[] | null
        error: { message: string } | null
      }
      if (profilesError) {
        console.error('[send-reminders] profiles query failed', profilesError.message)
        return json({ error: 'Internal error' }, 500)
      }

      const { data: habits, error: habitsError } = (await admin
        .from('habits')
        .select('id, user_id, name, target_count')
        .eq('archived', false)
        .eq('cadence', 'daily')) as {
        data: ReminderHabitRow[] | null
        error: { message: string } | null
      }
      if (habitsError) {
        console.error('[send-reminders] habits query failed', habitsError.message)
        return json({ error: 'Internal error' }, 500)
      }

      const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      const { data: logs, error: logsError } = (await admin
        .from('habit_logs')
        .select('user_id, habit_id, log_date, count')
        .gte('log_date', twoDaysAgo)) as {
        data: ReminderHabitLogRow[] | null
        error: { message: string } | null
      }
      if (logsError) {
        console.error('[send-reminders] habit_logs query failed', logsError.message)
        return json({ error: 'Internal error' }, 500)
      }

      const { data: recentNotifs, error: notifsError } = (await admin
        .from('notifications')
        .select('user_id, kind, action_url')
        .in('kind', ['habit', 'streak'])
        .gte('created_at', windowStart)) as {
        data: ReminderNotificationRow[] | null
        error: { message: string } | null
      }
      if (notifsError) {
        console.error('[send-reminders] notifications query failed', notifsError.message)
        return json({ error: 'Internal error' }, 500)
      }

      const existingKeys = new Set(
        (recentNotifs ?? []).map((n) => `${n.user_id}:${n.kind}:${n.action_url ?? ''}`),
      )

      const habitsByUser = new Map<string, ReminderHabitRow[]>()
      for (const habit of habits ?? []) {
        const list = habitsByUser.get(habit.user_id) ?? []
        list.push(habit)
        habitsByUser.set(habit.user_id, list)
      }

      const logCountMap = new Map<string, number>()
      for (const log of logs ?? []) {
        const key = `${log.user_id}:${log.habit_id}:${log.log_date}`
        logCountMap.set(key, (logCountMap.get(key) ?? 0) + (log.count ?? 0))
      }

      const inserts: Array<Record<string, unknown>> = []
      for (const profile of profiles ?? []) {
        const tz = profile.timezone || 'UTC'
        const { dateKey, hour } = dateInTimezone(now, tz)
        const prefs = profile.notification_prefs ?? {}

        // 1. Evening streak-at-risk alert (18:00–22:59 local time).
        if (
          prefs.streaks !== false &&
          hour >= 18 &&
          hour <= 22 &&
          (profile.current_streak ?? 0) > 0 &&
          profile.last_active_date !== dateKey
        ) {
          const key = `${profile.id}:streak:/app/focus`
          if (!existingKeys.has(key)) {
            existingKeys.add(key)
            inserts.push({
              user_id: profile.id,
              kind: 'streak',
              title: `Keep your ${profile.current_streak}-day streak alive`,
              body: 'Finish one habit or a quick focus session before midnight.',
              action_url: '/app/focus',
              sent_at: now.toISOString(),
            })
          }
        }

        // 2. Daily habits reminder (09:00–12:59 local time).
        if (prefs.habits !== false && hour >= 9 && hour <= 12) {
          const userHabits = habitsByUser.get(profile.id) ?? []
          const incomplete = userHabits.filter(
            (h) => (logCountMap.get(`${profile.id}:${h.id}:${dateKey}`) ?? 0) < (h.target_count ?? 1),
          )
          if (incomplete.length > 0) {
            const key = `${profile.id}:habit:/app/habits`
            if (!existingKeys.has(key)) {
              existingKeys.add(key)
              inserts.push({
                user_id: profile.id,
                kind: 'habit',
                title:
                  incomplete.length === 1
                    ? `Habit check-in: ${incomplete[0]!.name}`
                    : `${incomplete.length} daily habits waiting today`,
                body: 'Check them off to earn XP and advance your streak.',
                action_url: '/app/habits',
                sent_at: now.toISOString(),
              })
            }
          }
        }
      }

      if (inserts.length > 0) {
        const BATCH_SIZE = 200
        for (let i = 0; i < inserts.length; i += BATCH_SIZE) {
          const { error: insertError } = await admin
            .from('notifications')
            .insert(inserts.slice(i, i + BATCH_SIZE))
          if (insertError) {
            console.error('[send-reminders] batch insert failed', insertError.message)
            return json({ error: 'Internal error' }, 500)
          }
        }
      }

      return json({ ok: true, created: inserts.length })
    } catch (error) {
      console.error('[send-reminders] unexpected failure', error)
      return json({ error: 'Internal error' }, 500)
    }
  }
}
