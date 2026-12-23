import { describe, expect, it } from 'vitest'
import migration00016 from '../../../supabase/migrations/00016_xp_integrity.sql?raw'
import migration00021 from '../../../supabase/migrations/00021_core_security_and_pivot_decouple.sql?raw'
import migration00025 from '../../../supabase/migrations/00025_hidden_achievements.sql?raw'
import dbSource from '../db.ts?raw'
import { ACTIVITY_RULES, BADGE_THRESHOLDS, BADGES } from '@/services/gamification-service'

const sql16 = migration00016.replace(/--[^\n]*/g, '')
const sql21 = migration00021.replace(/--[^\n]*/g, '')
const sql25 = migration00025.replace(/--[^\n]*/g, '')

function functionBody(name: string, from: string): string {
  const start = from.indexOf(`create or replace function public.${name}(`)
  expect(start, `defines ${name}()`).toBeGreaterThan(-1)
  const open = from.indexOf('$$', start)
  return from.slice(open + 2, from.indexOf('$$', open + 2))
}

describe('00021 canonical XP integrity & security hardening', () => {
  it('defines canonical_activity_source() and rejects non-canonical IDs', () => {
    const body = functionBody('canonical_activity_source', sql21)
    expect(body).toContain("^[0-9a-fA-F-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    expect(body).toContain("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
  })

  it('uses canonical source ID and rolling 24h cap in record_activity()', () => {
    const body = functionBody('record_activity', sql21)
    expect(body).toContain('public.canonical_activity_source(p_event, p_source_id)')
    expect(body).toContain('public.award_xp(v_user, p_event, v_canonical, v_amount)')
    expect(body).toContain("interval '24 hours'")
  })

  it('advances streak on habit_completed to match ACTIVITY_RULES', () => {
    expect(ACTIVITY_RULES.habit_completed.advancesStreak).toBe(true)
    expect(sql21).toMatch(/update public\.xp_rewards\s+set advances_streak = true\s+where event = 'habit_completed';/)
  })

  it('freezes role, plan, email, and cooldowns timezone in guard_profile_progress()', () => {
    const body = functionBody('guard_profile_progress', sql21)
    expect(body).toContain("new.role             := 'student';")
    expect(body).toContain("new.plan             := 'free';")
    expect(body).toContain('new.email is distinct from old.email')
    expect(body).toContain('pg_timezone_names')
    expect(body).toContain("interval '7 days'")
    expect(body).toContain("errcode = 'XP001'")
    expect(dbSource).toContain("PROGRESS_LOCKED = 'XP001'")
  })

  it('pins search_path = public, pg_temp on set_updated_at, handle_new_user, and is_admin', () => {
    for (const fn of ['set_updated_at', 'handle_new_user', 'is_admin']) {
      const idx = sql21.indexOf(`create or replace function public.${fn}(`)
      expect(idx).toBeGreaterThan(-1)
      const header = sql21.slice(idx, sql21.indexOf('$$', idx))
      expect(header, fn).toContain('set search_path = public, pg_temp')
    }
    expect(sql21).toContain('revoke all on function public.is_admin() from public;')
  })

  it('decouples 00021 badge_earned() from retired assignments/notes tables', () => {
    const body = functionBody('badge_earned', sql21)
    expect(body).not.toContain('public.assignments')
    expect(body).not.toContain('public.notes')
    const baseStandardIds = BADGES.filter((b) => !b.hidden).map((b) => b.id).sort()
    const ruled = [...body.matchAll(/when '([\w-]+)' then/g)].map((m) => m[1]).sort()
    expect(ruled).toEqual(baseStandardIds)
  })

  it('adds atomic log_focus_session RPC granted only to authenticated', () => {
    expect(sql21).toContain('create or replace function public.log_focus_session(')
    expect(sql21).toContain('grant execute on function public.log_focus_session(')
    expect(sql21).toContain('revoke all on function public.log_focus_session(')
  })

  it('retains base progress lock trigger in 00016', () => {
    expect(sql16).toContain('create trigger profiles_guard_progress')
  })
})

describe('00025 hidden achievements catalog & verification', () => {
  it('seeds every badge in BADGES with matching hidden flags and rewards', () => {
    expect(sql25).toContain('add column if not exists hidden boolean not null default false')
    for (const badge of BADGES) {
      expect(sql25, `seeds ${badge.id}`).toContain(`('${badge.id}'`)
    }
    expect(BADGES.filter((b) => b.hidden).length).toBeGreaterThanOrEqual(16)
  })

  it('covers all 24 badges and thresholds in badge_earned() without retired tables', () => {
    const body = functionBody('badge_earned', sql25)
    expect(body).not.toContain('public.assignments')
    expect(body).not.toContain('public.notes')
    const ruled = [...body.matchAll(/when '([\w-]+)' then/g)].map((m) => m[1]).sort()
    expect(ruled).toEqual(BADGES.map((b) => b.id).sort())
    for (const [badgeId, threshold] of Object.entries(BADGE_THRESHOLDS)) {
      const after = body.split(`when '${badgeId}' then`)[1] ?? ''
      const nextWhen = after.search(/\b(when|else)\b/)
      const branch = nextWhen >= 0 ? after.slice(0, nextWhen) : after
      const matches = [...branch.matchAll(/>=\s*(\d+)/g)]
      expect(Number(matches.at(-1)?.[1]), badgeId).toBe(threshold)
    }
    expect(sql25).toContain('revoke all on function public.badge_earned(uuid, text) from anon;')
    expect(sql25).toContain('revoke all on function public.badge_earned(uuid, text) from authenticated;')
  })
})
