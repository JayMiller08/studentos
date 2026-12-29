import { describe, expect, it } from 'vitest'
import migration00029 from '../../../supabase/migrations/00029_friends_and_focus_notifications.sql?raw'
import {
  FOCUS_NOTIFY_COOLDOWN_MINUTES,
  FRIEND_MESSAGES,
  FRIEND_REQUEST_DAILY_CAP,
} from '@/lib/squads'

const sql29 = migration00029.replace(/--[^\n]*/g, '')

describe('00029 friends, squad invite acceptance alerts & focus notifications', () => {
  it('locks friendships table behind RLS and revokes direct client access', () => {
    expect(sql29).toContain('create table if not exists public.friendships')
    expect(sql29).toContain('alter table public.friendships enable row level security;')
    expect(sql29).toContain('revoke all on public.friendships from anon, authenticated;')
    expect(sql29).toContain('create unique index if not exists friendships_active_pair_idx')
  })

  it('keeps my_friends() strictly private to auth.uid() with zero PII', () => {
    const start = sql29.indexOf('create or replace function public.my_friends()')
    const end = sql29.indexOf('create or replace function public.friend_status_with')
    const fn = sql29.slice(start, end)
    expect(fn).toContain('v_user uuid := auth.uid();')
    expect(fn).toContain('revoke all on function public.my_friends() from anon;')
    expect(fn).toContain('grant execute on function public.my_friends() to authenticated;')
    expect(fn).not.toMatch(/\bemail\b/i)
    expect(fn).not.toMatch(/\bfull_name\b/i)
    expect(fn).toContain("p.notification_prefs ->> 'share_focus_status'")
  })

  it('enforces FRIEND_REQUEST_DAILY_CAP and exact error copy in send_friend_request()', () => {
    const start = sql29.indexOf('create or replace function public.send_friend_request(')
    const end = sql29.indexOf('create or replace function public.respond_friend_request(')
    const fn = sql29.slice(start, end)
    expect(fn).toContain(`>= ${FRIEND_REQUEST_DAILY_CAP} then`)
    expect(fn).toContain('perform 1 from public.profiles p where p.id = v_user for update;')
    expect(fn).toContain(FRIEND_MESSAGES.claimHandleFirst)
    expect(fn).toContain("accepted your friend request")
    expect(fn).toContain("sent you a friend request")
    expect(fn).toContain('revoke all on function public.send_friend_request(text) from anon;')
    expect(fn).toContain('grant execute on function public.send_friend_request(text) to authenticated;')
  })

  it('notifies requester on accept in respond_friend_request()', () => {
    const start = sql29.indexOf('create or replace function public.respond_friend_request(')
    const end = sql29.indexOf('create or replace function public.cancel_friend_request(')
    const fn = sql29.slice(start, end)
    expect(fn).toContain('accepted your friend request')
    expect(fn).toContain("'/app/profile'")
    expect(fn).toContain('revoke all on function public.respond_friend_request(uuid, text) from anon;')
    expect(fn).toContain('grant execute on function public.respond_friend_request(uuid, text) to authenticated;')
  })

  it('notifies inviter on accept and links friends in respond_squad_invite()', () => {
    const start = sql29.indexOf('create or replace function public.respond_squad_invite(')
    const end = sql29.indexOf('alter table public.squad_members')
    const fn = sql29.slice(start, end)
    expect(fn).toContain('perform public.maybe_claim_profile_handle(v_user, v_handle);')
    expect(fn).toContain('accepted your squad invite')
    expect(fn).toContain('insert into public.friendships')
    expect(fn).toContain('revoke all on function public.respond_squad_invite(uuid, text, text) from anon;')
    expect(fn).toContain('grant execute on function public.respond_squad_invite(uuid, text, text) to authenticated;')
  })

  it('notifies squadmates when a member starts focusing with opt-out and cooldown guards', () => {
    const start = sql29.indexOf('create or replace function public.set_squad_focus_status(')
    const fn = sql29.slice(start)
    expect(sql29).toContain('add column if not exists focus_notified_at timestamptz;')
    expect(fn).toContain("v_caller_prefs ->> 'share_focus_status'")
    expect(fn).toContain(`interval '${FOCUS_NOTIFY_COOLDOWN_MINUTES} minutes'`)
    expect(fn).toContain('v_should_notify := (not v_same_session) and v_cooldown_elapsed;')
    expect(fn).toContain("'/app/focus'")
    expect(fn).toContain('perform public.notify_user_squad(')
    expect(fn).toContain('revoke all on function public.set_squad_focus_status(text, timestamptz, timestamptz) from anon;')
    expect(fn).toContain('grant execute on function public.set_squad_focus_status(text, timestamptz, timestamptz) to authenticated;')
  })
})
