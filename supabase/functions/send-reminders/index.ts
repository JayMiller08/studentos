/**
 * Reminder generator — Supabase Edge Function (server-only cron).
 *
 * Generates in-app notifications for:
 *   1. Streak-at-risk alerts (active streak not yet updated today in user's timezone)
 *   2. Incomplete daily habit check-ins
 *
 * Invoked hourly by `.github/workflows/reminders-cron.yml` (or pg_cron + pg_net)
 * using `POST` and the `x-cron-secret` header. Fails closed if CRON_SECRET is
 * unset. Uses constant-time secret comparison, zero CORS headers, generic 500
 * messages, and batched DB queries (no N+1 loop).
 */
import { createClient } from '@supabase/supabase-js'
import { createRemindersHandler } from './logic.ts'

export const handleRemindersRequest = createRemindersHandler({
  createClient,
  getEnv: (key) => Deno.env.get(key),
})

if (import.meta.main) {
  Deno.serve(handleRemindersRequest)
}
