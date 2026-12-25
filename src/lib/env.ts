import { z } from 'zod'
import { normalizeSiteUrl, siteUrlProblem } from '@/lib/site-config'

/**
 * Runtime-validated environment configuration.
 * Supabase credentials are optional: when absent the app runs in
 * "local demo mode" (device-local persistence, simulated auth).
 *
 * `siteUrl` and `appUrl` are different things. `siteUrl` is the one public
 * origin search engines should know (canonical links, the sitemap), the same
 * for every deployment. `appUrl` is where *this* deployment lives, for auth
 * redirects, so a preview build sends people back to the preview.
 */
const EnvSchema = z.object({
  supabaseUrl: z.url().optional(),
  supabaseAnonKey: z.string().min(20).optional(),
  vapidPublicKey: z.string().min(20).optional(),
  appUrl: z.url(),
  appEnv: z.enum(['development', 'preview', 'production']),
  siteUrl: z.url().refine((value) => siteUrlProblem(value, { requireHttps: false }) === null, {
    message: 'must be an http(s) origin with no path, e.g. https://studentos.co.za',
  }),
})

export type Env = z.infer<typeof EnvSchema>

function normalize(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function loadEnv(): Env {
  // `window` is absent in unit tests / SSR-style tooling.
  const origin =
    typeof window === 'undefined' ? 'http://localhost:5173' : window.location.origin
  const parsed = EnvSchema.safeParse({
    supabaseUrl: normalize(import.meta.env.VITE_SUPABASE_URL),
    supabaseAnonKey: normalize(import.meta.env.VITE_SUPABASE_ANON_KEY),
    vapidPublicKey: normalize(import.meta.env.VITE_VAPID_PUBLIC_KEY),
    appUrl: normalize(import.meta.env.VITE_APP_URL) ?? origin,
    appEnv: normalize(import.meta.env.VITE_APP_ENV) ?? (import.meta.env.DEV ? 'development' : 'production'),
    // A production build cannot reach here without it (vite.config.ts
    // refuses to build); in development and tests this origin stands in.
    siteUrl: normalizeSiteUrl(import.meta.env.VITE_SITE_URL) ?? origin,
  })

  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid environment configuration — ${issues}`)
  }

  // Misconfiguration guard: providing only one half of the Supabase pair is
  // almost certainly a deploy mistake; fail loudly instead of silently
  // falling back to demo mode in production.
  const { supabaseUrl, supabaseAnonKey } = parsed.data
  if (Boolean(supabaseUrl) !== Boolean(supabaseAnonKey)) {
    throw new Error(
      'Invalid environment configuration — VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set together.',
    )
  }

  return parsed.data
}

export const env: Env = loadEnv()

export const isSupabaseConfigured: boolean = Boolean(env.supabaseUrl && env.supabaseAnonKey)

export const isWebPushConfigured: boolean = Boolean(isSupabaseConfigured && env.vapidPublicKey)
