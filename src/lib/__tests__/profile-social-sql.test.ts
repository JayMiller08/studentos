import { describe, expect, it } from 'vitest'
import migration00024 from '../../../supabase/migrations/00024_social_profiles.sql?raw'
import {
  BANNER_THEMES,
  KUDOS_DAILY_CAP,
  KUDOS_TARGET_COOLDOWN_HOURS,
  PROFILE_KUDOS_ORDER,
  PROFILE_LIMITS,
} from '@/lib/profile-social'

const sql24 = migration00024.replace(/--[^\n]*/g, '')

describe('00024 social profiles security & invariants', () => {
  it('enforces profile customization limits matching lib/profile-social.ts', () => {
    expect(sql24).toContain(`char_length(bio) <= ${PROFILE_LIMITS.bioMax}`)
    expect(sql24).toContain(`char_length(status_text) <= ${PROFILE_LIMITS.statusMax}`)
    expect(sql24).toContain(`char_length(status_emoji) <= ${PROFILE_LIMITS.statusEmojiMax}`)
    expect(sql24).toContain(`coalesce(array_length(pinned_badges, 1), 0) <= ${PROFILE_LIMITS.pinnedBadgesMax}`)
    for (const theme of BANNER_THEMES) {
      expect(sql24).toContain(`'${theme.id}'`)
    }
  })

  it('locks profile_kudos behind RLS and revokes direct client access', () => {
    expect(sql24).toContain('alter table public.profile_kudos enable row level security;')
    expect(sql24).toContain('revoke all on public.profile_kudos from anon, authenticated;')
  })

  it('enforces kudos kinds, cooldown, daily cap, and strict auth grants on send_profile_kudos()', () => {
    for (const kind of PROFILE_KUDOS_ORDER) {
      expect(sql24).toContain(`'${kind}'`)
    }
    expect(sql24).toContain(`interval '${KUDOS_TARGET_COOLDOWN_HOURS} hours'`)
    expect(sql24).toContain(`>= ${KUDOS_DAILY_CAP} then`)
    expect(sql24).toContain('perform 1 from public.profiles p where p.id = v_user for update;')
    expect(sql24).toContain('revoke all on function public.send_profile_kudos(text, text) from anon;')
    expect(sql24).toContain('grant execute on function public.send_profile_kudos(text, text) to authenticated;')
  })

  it('drops and recreates public_profile_by_handle() without exposing email or full_name', () => {
    expect(sql24).toContain('drop function if exists public.public_profile_by_handle(text);')
    expect(sql24).toContain('grant execute on function public.public_profile_by_handle(text) to anon, authenticated;')

    const start = sql24.indexOf('create or replace function public.public_profile_by_handle')
    expect(start).toBeGreaterThan(-1)
    const fnBlock = sql24.slice(start)
    expect(fnBlock).not.toMatch(/\bemail\b/i)
    expect(fnBlock).not.toMatch(/\bfull_name\b/i)
  })

  it('restricts squad_mates array inside public_profile_by_handle() to signed-in callers', () => {
    const start = sql24.indexOf('create or replace function public.public_profile_by_handle')
    const fnBlock = sql24.slice(start)
    expect(fnBlock).toContain('if v_viewer is not null then')
    expect(fnBlock).toContain('into v_mates')
  })
})
