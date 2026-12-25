/**
 * Shared CORS headers for browser-facing Edge Functions.
 * Restricts Access-Control-Allow-Origin to APP_URL (plus localhost in dev).
 */
const APP_URL = Deno.env.get('APP_URL')?.replace(/\/+$/, '')

const ALLOWED_ORIGINS = new Set<string>([
  ...(APP_URL ? [APP_URL] : []),
  'https://studentos.co.za',
  'http://localhost:5173',
])

export function corsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get('origin') ?? ''
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : (APP_URL ?? 'https://studentos.co.za')
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

export function jsonResponse(body: unknown, status = 200, req?: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...(req ? corsHeaders(req) : {}),
      'Content-Type': 'application/json',
    },
  })
}
