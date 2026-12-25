/**
 * Web Push delivery — Supabase Edge Function.
 *
 * Triggered by:
 *   1. Supabase Database Webhook on `public.notifications` INSERT (authenticated
 *      via `x-push-secret` matching `PUSH_WEBHOOK_SECRET`).
 *   2. Authenticated Settings test button (`Authorization: Bearer <jwt>`,
 *      `{ action: 'test' }`).
 */
import { createClient } from '@supabase/supabase-js'
import { createPushHandler } from './logic.ts'

export const handlePushRequest = createPushHandler({
  createClient,
  getEnv: (key) => Deno.env.get(key),
})

if (import.meta.main) {
  Deno.serve(handlePushRequest)
}
