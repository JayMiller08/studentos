import { describe, expect, it } from 'vitest'
import migration00020 from '../../../supabase/migrations/00020_squads.sql?raw'
import migration00022 from '../../../supabase/migrations/00022_squad_cofocus_and_nudges.sql?raw'
import migration00023 from '../../../supabase/migrations/00023_squad_invitations_and_handles.sql?raw'
import {
  HANDLE_PATTERN,
  INVITE_DAILY_CAP,
  JOIN_FAILURES_PER_HOUR,
  NUDGE_DAILY_CAP,
  NUDGE_TARGET_COOLDOWN_HOURS,
  SQUAD_CODE_ALPHABET,
  SQUAD_CODE_LENGTH,
  SQUAD_MAX,
  SQUAD_MESSAGES,
  SQUAD_NAME_LENGTH,
} from '@/lib/squads'

const sql20 = migration00020.replace(/--[^\n]*/g, '')
const sql22 = migration00022.replace(/--[^\n]*/g, '')
const sql23 = migration00023.replace(/--[^\n]*/g, '')

describe('00020 base squad rules match lib/squads.ts', () => {
  it(`caps a squad at SQUAD_MAX (${SQUAD_MAX})`, () => {
    expect(sql20).toContain(`if v_count >= ${SQUAD_MAX} then`)
    expect(sql20).toContain(`'${SQUAD_MESSAGES.full}' using errcode = 'SQ001'`)
  })

  it('uses the same code alphabet, length, handle pattern, and name lengths', () => {
    expect(sql20).toContain(`join_code ~ '^[${SQUAD_CODE_ALPHABET}]{${SQUAD_CODE_LENGTH}}$'`)
    expect(sql20).toContain(`handle ~ '${HANDLE_PATTERN.source}'`)
    expect(sql20).toContain(`check (char_length(name) between ${SQUAD_NAME_LENGTH.min} and ${SQUAD_NAME_LENGTH.max})`)
  })
})

describe('00022 expanded social (live co-focus & nudges)', () => {
  it('decouples squad_week_xp() from quest_week() via user_week_window()', () => {
    expect(sql22).toContain('create or replace function public.user_week_window(p_user_id uuid)')
    expect(sql22).toContain('public.user_week_window(p_user_id) w')
    expect(sql22).not.toContain('public.quest_week(')
  })

  it('locks squad_nudges table completely from direct client access', () => {
    expect(sql22).toContain('alter table public.squad_nudges enable row level security;')
    expect(sql22).toContain('revoke all on public.squad_nudges from anon, authenticated;')
  })

  it('enforces cooldown and daily cap in send_squad_nudge() matching lib/squads.ts', () => {
    expect(sql22).toContain(`interval '${NUDGE_TARGET_COOLDOWN_HOURS} hours'`)
    expect(sql22).toContain(`>= ${NUDGE_DAILY_CAP} then`)
    expect(sql22).toContain('perform 1 from public.profiles p where p.id = v_user for update;')
  })

  it('drops squad_board() before recreating with live co-focus columns and re-grants authenticated', () => {
    expect(sql22).toContain('drop function if exists public.squad_board();')
    expect(sql22).toContain('focus_mode       text')
    expect(sql22).toContain('is_focusing      boolean')
    expect(sql22).toContain('grant execute on function public.squad_board() to authenticated;')
    expect(sql22).toContain('revoke all on function public.squad_board() from anon;')
  })

  it('locks caller profile row in join_squad() to close failure-count TOCTOU race', () => {
    expect(sql22).toMatch(/join_squad[\s\S]*?perform 1 from public\.profiles p where p\.id = v_user for update;[\s\S]*?squad_join_failures/)
    expect(sql22).toContain(`>= ${JOIN_FAILURES_PER_HOUR} then`)
  })
})

describe('00023 squad invitations & public handles', () => {
  it('enforces global handle uniqueness and format matching lib/squads.ts', () => {
    expect(sql23).toContain(`handle ~ '${HANDLE_PATTERN.source}'`)
    expect(sql23).toContain('create unique index if not exists profiles_handle_lower_idx')
    expect(sql23).toContain('grant execute on function public.set_profile_handle(text) to authenticated;')
  })

  it('locks squad_invitations table completely behind RLS and RPCs', () => {
    expect(sql23).toContain('alter table public.squad_invitations enable row level security;')
    expect(sql23).toContain('revoke all on public.squad_invitations from anon, authenticated;')
  })

  it('grants privacy-safe public previews to anon & authenticated without exposing email or full_name', () => {
    expect(sql23).toContain('grant execute on function public.public_profile_by_handle(text) to anon, authenticated;')
    expect(sql23).toContain('grant execute on function public.preview_squad_invite(text, text) to anon, authenticated;')
    const publicFnBlock = sql23.slice(
      sql23.indexOf('create or replace function public.public_profile_by_handle'),
      sql23.indexOf('create or replace function public.send_squad_invite'),
    )
    expect(publicFnBlock).not.toMatch(/\bemail\b/i)
    expect(publicFnBlock).not.toMatch(/\bfull_name\b/i)
  })

  it('enforces INVITE_DAILY_CAP and strict auth grants on invitation RPCs', () => {
    expect(sql23).toContain(`>= ${INVITE_DAILY_CAP} then`)
    expect(sql23).toContain('revoke all on function public.send_squad_invite(text) from anon;')
    expect(sql23).toContain('revoke all on function public.my_squad_invitations() from anon;')
    expect(sql23).toContain('revoke all on function public.respond_squad_invite(uuid, text, text) from anon;')
    expect(sql23).toContain('revoke all on function public.cancel_squad_invite(uuid) from anon;')
  })
})
