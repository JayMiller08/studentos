// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SQUAD_MESSAGES, studyWeek } from '@/lib/squads'
import { toDateKey } from '@/lib/utils'

const user = (n: string) => `00000000-0000-4000-8000-00000000000${n}`
const A = user('a')
const B = user('b')
const C = user('c')
const D = user('d')
const E = user('e')
const F = user('f')
const G = user('g')

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

async function demo() {
  vi.doMock('@/lib/supabase', () => ({ supabase: null, isSupabaseConfigured: false }))
  const { squadService } = await import('@/services/squad-service')
  const { localDb } = await import('@/lib/local-db')
  for (const id of [A, B, C, D, E, F, G]) {
    localDb.insert('profiles', {
      id,
      xp: 0,
      level: 1,
      current_streak: 0,
      longest_streak: 0,
      last_active_date: null,
      streak_freezes: 1,
    })
  }
  return { squadService, localDb }
}

describe('demo mode', () => {
  it('starts a squad with its owner in it', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, '  Focus   Crew ', 'ayanda')
    expect(joinCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    expect(await squadService.mine(A)).toMatchObject({
      name: 'Focus Crew',
      role: 'owner',
      handle: 'ayanda',
      memberCount: 1,
      joinCode,
    })
    expect(await squadService.mine(B)).toBeNull()
  })

  it('refuses a second squad, a bad name and a bad handle', async () => {
    const { squadService } = await demo()
    await squadService.create(A, 'Crew', 'ayanda')
    await expect(squadService.create(A, 'Again', 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.alreadyInToStart)
    await expect(squadService.create(B, 'x', 'bongani')).rejects.toThrow(SQUAD_MESSAGES.name)
    await expect(squadService.create(B, 'Stats', 'b!')).rejects.toThrow(SQUAD_MESSAGES.handle)
  })

  it('joins with a code up to six, then refuses when full', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    const messy = `${joinCode.slice(0, 4).toLowerCase()}-${joinCode.slice(4)}`
    expect(await squadService.join(B, messy, 'bongani')).toMatchObject({ name: 'Crew' })
    for (const [who, handle] of [
      [C, 'chloe'],
      [D, 'dumi'],
      [E, 'emma'],
      [F, 'fezile'],
    ] as const) {
      await squadService.join(who, joinCode, handle)
    }
    expect((await squadService.mine(A))!.memberCount).toBe(6)
    await expect(squadService.join(G, joinCode, 'gugu')).rejects.toThrow(SQUAD_MESSAGES.full)
  })

  it('tracks live co-focus status and clears it on stop', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')

    await squadService.setFocusStatus(B, {
      mode: 'pomodoro',
      startedAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 20 * 60_000).toISOString(),
    })
    let board = await squadService.board(A)
    expect(board.find((m) => m.handle === 'bongani')).toMatchObject({
      isFocusing: true,
      focusMode: 'pomodoro',
    })

    await squadService.setFocusStatus(B, null)
    board = await squadService.board(A)
    expect(board.find((m) => m.handle === 'bongani')).toMatchObject({
      isFocusing: false,
      focusMode: null,
    })
  })

  it('enforces template nudge cooldowns and populates the activity feed', async () => {
    const { squadService } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')

    await squadService.sendNudge(A, 'bongani', 'cheer')
    await expect(squadService.sendNudge(A, 'bongani', 'focus_invite')).rejects.toThrow(SQUAD_MESSAGES.nudgeCooldown)
    await expect(squadService.sendNudge(A, 'ayanda', 'cheer')).rejects.toThrow(SQUAD_MESSAGES.nudgeSelf)

    const feed = await squadService.activityFeed(B)
    expect(feed).toHaveLength(1)
    expect(feed[0]).toMatchObject({
      senderHandle: 'ayanda',
      recipientHandle: 'bongani',
      kind: 'cheer',
      isForMe: true,
    })
  })

  it("builds the table from each member's own week", async () => {
    const { squadService, localDb } = await demo()
    const { joinCode } = await squadService.create(A, 'Crew', 'ayanda')
    await squadService.join(B, joinCode, 'bongani')
    const week = studyWeek()
    const inWeek = new Date(week.start.getTime() + 3_600_000).toISOString()
    const lastWeek = new Date(week.start.getTime() - 1000).toISOString()
    localDb.insert('xp_ledger', { user_id: B, event: 'pomodoro_completed', source_id: 'p1', amount: 50, created_at: inWeek })
    localDb.insert('xp_ledger', { user_id: B, event: 'habit_completed', source_id: 'old', amount: 5, created_at: lastWeek })
    localDb.insert('xp_ledger', { user_id: A, event: 'habit_completed', source_id: 'h1', amount: 5, created_at: inWeek })
    localDb.update('profiles', B, { current_streak: 6, last_active_date: toDateKey(new Date()) })

    const board = await squadService.board(B)
    expect(board.map((row) => row.handle)).toEqual(['bongani', 'ayanda'])
    expect(board[0]).toMatchObject({
      handle: 'bongani',
      isMe: true,
      role: 'member',
      weeklyXp: 50,
      streak: 6,
      isFocusing: false,
    })
    expect(board[1]).toMatchObject({ handle: 'ayanda', isMe: false, role: 'owner', weeklyXp: 5, streak: 0 })
  })
})

describe('with Supabase', () => {
  async function connected(reply: (name: string, args: unknown) => { data: unknown; error: unknown }) {
    const calls: Array<{ name: string; args: unknown }> = []
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args })
        return reply(name, args)
      },
    }
    vi.doMock('@/lib/supabase', () => ({ supabase: client, isSupabaseConfigured: true }))
    const { squadService } = await import('@/services/squad-service')
    const { DbError } = await import('@/services/db')
    return { squadService, calls, DbError }
  }

  it('reads standings with live focus columns from squad_board RPC', async () => {
    const { squadService, calls } = await connected((name) =>
      name === 'my_squad'
        ? { data: [{ squad_id: 's1', name: 'Crew', join_code: 'ABCDEFGH', role: 'member', handle: 'bongani', member_count: 2 }], error: null }
        : {
            data: [
              { handle: 'chloe', is_me: false, role: 'owner', weekly_xp: 40, streak: 2, focus_mode: 'pomodoro', focus_started_at: '2026-12-23T08:00:00Z', focus_ends_at: '2026-12-23T08:25:00Z', is_focusing: true },
              { handle: 'bongani', is_me: true, role: 'member', weekly_xp: 90, streak: 5, focus_mode: null, focus_started_at: null, focus_ends_at: null, is_focusing: false },
            ],
            error: null,
          },
    )
    expect(await squadService.mine(B)).toEqual({
      id: 's1',
      name: 'Crew',
      joinCode: 'ABCDEFGH',
      role: 'member',
      handle: 'bongani',
      memberCount: 2,
    })
    expect(await squadService.board(B)).toEqual([
      { handle: 'bongani', isMe: true, role: 'member', weeklyXp: 90, streak: 5, focusMode: null, focusStartedAt: null, focusEndsAt: null, isFocusing: false },
      { handle: 'chloe', isMe: false, role: 'owner', weeklyXp: 40, streak: 2, focusMode: 'pomodoro', focusStartedAt: '2026-12-23T08:00:00Z', focusEndsAt: '2026-12-23T08:25:00Z', isFocusing: true },
    ])
    expect(calls).toEqual([
      { name: 'my_squad', args: {} },
      { name: 'squad_board', args: {} },
    ])
  })

  it('calls set_squad_focus_status, send_squad_nudge, and squad_activity_feed RPCs', async () => {
    const { squadService, calls } = await connected(() => ({ data: [], error: null }))
    await squadService.setFocusStatus(A, { mode: 'deep_work', startedAt: '2026-12-23T08:00:00Z' })
    await squadService.sendNudge(A, 'chloe', 'focus_invite')
    await squadService.activityFeed(A, 10)
    expect(calls).toEqual([
      { name: 'set_squad_focus_status', args: { p_mode: 'deep_work', p_started_at: '2026-12-23T08:00:00Z', p_ends_at: null } },
      { name: 'send_squad_nudge', args: { p_target_handle: 'chloe', p_kind: 'focus_invite' } },
      { name: 'squad_activity_feed', args: { p_limit: 10 } },
    ])
  })

  it('keeps unexpected errors as DbError', async () => {
    const { squadService, DbError } = await connected(() => ({
      data: null,
      error: { message: 'permission denied for function squad_board', code: '42501' },
    }))
    await expect(squadService.board(B)).rejects.toBeInstanceOf(DbError)
  })
})

describe('bidirectional invitations & public handles (demo mode)', () => {
  it('claims unique handles, previews public profiles/invites without PII, and enforces invite rules', async () => {
    const { squadService } = await demo()
    const { profileService } = await import('@/services/profile-service')

    expect(await profileService.setHandle(A, 'ayanda')).toBe('ayanda')
    expect(await profileService.setHandle(B, 'bongani')).toBe('bongani')
    await expect(profileService.setHandle(C, 'AYANDA')).rejects.toThrow(SQUAD_MESSAGES.handleAlreadyTaken)

    const { joinCode } = await squadService.create(A, 'Focus Crew', 'ayanda')

    // Public profile preview (no email/full_name)
    const pub = await squadService.publicProfile('BONGANI', A)
    expect(pub).toEqual({
      handle: 'bongani',
      level: 1,
      streak: 0,
      inSquad: false,
      squadName: null,
      isMe: false,
    })

    // Squad invite preview
    const preview = await squadService.previewInvite(joinCode, 'ayanda')
    expect(preview).toMatchObject({
      squadName: 'Focus Crew',
      memberCount: 1,
      maxMembers: 6,
      isFull: false,
      inviterHandle: 'ayanda',
    })

    // Self-invite and duplicate pending invite refusals
    await expect(squadService.sendInvite(A, 'ayanda')).rejects.toThrow(SQUAD_MESSAGES.inviteSelf)
    const invite = (await squadService.sendInvite(A, 'bongani'))!
    await expect(squadService.sendInvite(A, 'bongani')).rejects.toThrow(
      SQUAD_MESSAGES.inviteAlreadyPending('bongani'),
    )

    // Both outgoing and incoming lists show the pending invite
    expect((await squadService.invitations(A)).map((i) => i.direction)).toEqual(['outgoing'])
    expect((await squadService.invitations(B)).map((i) => i.direction)).toEqual(['incoming'])

    // Accept joins squad and clears pending invites
    const accepted = await squadService.respondInvite(B, invite.id, 'accept')
    expect(accepted).toMatchObject({ name: 'Focus Crew' })
    expect((await squadService.mine(B))?.name).toBe('Focus Crew')
    expect(await squadService.invitations(B)).toEqual([])
  })

  it('supports declining and cancelling pending invitations', async () => {
    const { squadService } = await demo()
    const { profileService } = await import('@/services/profile-service')
    await profileService.setHandle(A, 'ayanda')
    await profileService.setHandle(B, 'bongani')
    await profileService.setHandle(C, 'chloe')
    await squadService.create(A, 'Focus Crew', 'ayanda')

    const inviteB = (await squadService.sendInvite(A, 'bongani'))!
    await squadService.respondInvite(B, inviteB.id, 'decline')
    expect(await squadService.mine(B)).toBeNull()
    expect(await squadService.invitations(A)).toEqual([])

    const inviteC = (await squadService.sendInvite(A, 'chloe'))!
    await squadService.cancelInvite(A, inviteC.id)
    expect(await squadService.invitations(C)).toEqual([])
  })
})
