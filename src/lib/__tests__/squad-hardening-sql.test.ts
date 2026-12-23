import { describe, expect, it } from 'vitest'
import migration00026 from '../../../supabase/migrations/00026_squad_hardening.sql?raw'
import { JOIN_FAILURES_PER_HOUR } from '@/lib/squads'

const sql26 = migration00026.replace(/--[^\n]*/g, '')

describe('00026 squad hardening', () => {
  it('defines maybe_claim_profile_handle() as private security definer helper', () => {
    expect(sql26).toContain('create or replace function public.maybe_claim_profile_handle(')
    expect(sql26).toContain('revoke all on function public.maybe_claim_profile_handle(uuid, text) from anon;')
    expect(sql26).toContain('revoke all on function public.maybe_claim_profile_handle(uuid, text) from authenticated;')
    expect(sql26).toContain('exception when unique_violation then')
  })

  it('gates squad_board() live focus fields on share_focus_status', () => {
    const start = sql26.indexOf('create or replace function public.squad_board()')
    const fn = sql26.slice(start, sql26.indexOf('create or replace function public.create_squad'))
    expect(fn).toContain("p.notification_prefs ->> 'share_focus_status'")
    expect(fn).toContain('left join public.profiles p on p.id = m.user_id')
    expect(fn).toContain('revoke all on function public.squad_board() from anon;')
    expect(fn).toContain('grant execute on function public.squad_board() to authenticated;')
  })

  it('preserves join_squad() row lock and failure cap while auto-claiming handle', () => {
    const start = sql26.indexOf('create or replace function public.join_squad(')
    const fn = sql26.slice(start, sql26.indexOf('create or replace function public.respond_squad_invite'))
    expect(fn).toContain('perform 1 from public.profiles p where p.id = v_user for update;')
    expect(fn).toContain(`>= ${JOIN_FAILURES_PER_HOUR} then`)
    expect(fn).toContain('perform public.maybe_claim_profile_handle(v_user, v_handle);')
  })

  it('calls maybe_claim_profile_handle() in create_squad() and respond_squad_invite()', () => {
    const createStart = sql26.indexOf('create or replace function public.create_squad(')
    const joinStart = sql26.indexOf('create or replace function public.join_squad(')
    const respondStart = sql26.indexOf('create or replace function public.respond_squad_invite(')
    expect(sql26.slice(createStart, joinStart)).toContain('perform public.maybe_claim_profile_handle(v_user, v_handle);')
    expect(sql26.slice(respondStart)).toContain('perform public.maybe_claim_profile_handle(v_user, v_handle);')
  })
})
