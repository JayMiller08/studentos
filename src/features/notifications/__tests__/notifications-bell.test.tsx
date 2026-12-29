// @vitest-environment jsdom
import * as React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FriendEntry } from '@/services/friends-service'
import type { SquadInvitation } from '@/services/squad-service'
import type { AppNotification } from '@/types/models'

const state = {
  handle: 'night_owl' as string | null,
  notifications: [] as AppNotification[],
  friends: [] as FriendEntry[],
  squadInvites: [] as SquadInvitation[],
  respondFriend: vi.fn(),
  respondSquad: vi.fn(),
}

vi.mock('@/app/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'u1@example.com' },
    profile: { id: 'u1', handle: state.handle },
  }),
}))

vi.mock('@/features/notifications/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/notifications/hooks')>()
  return {
    ...actual,
    useNotifications: () => ({ data: state.notifications }),
    useNotificationActions: () => ({
      markRead: { mutate: vi.fn() },
      markAllRead: { mutate: vi.fn() },
      remove: { mutate: vi.fn() },
    }),
  }
})

vi.mock('@/features/friends/hooks', () => ({
  useMyFriends: () => ({ data: state.friends }),
  useRespondFriendRequest: () => ({ mutate: state.respondFriend, isPending: false }),
}))

vi.mock('@/features/squad/hooks', () => ({
  useSquadInvitations: () => ({ data: state.squadInvites }),
  useRespondSquadInvite: () => ({ mutate: state.respondSquad, isPending: false }),
}))

const { NotificationsBell } = await import('@/features/notifications/notifications-bell')
const { sanitizeNotificationActionUrl } = await import('@/features/notifications/hooks')
const { readActiveLocalFocus } = await import('@/features/squad/use-squad-presence')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLElement | null = null

beforeEach(() => {
  localStorage.clear()
  state.handle = 'night_owl'
  state.notifications = []
  state.friends = []
  state.squadInvites = []
  state.respondFriend.mockReset()
  state.respondSquad.mockReset()
})

afterEach(() => {
  React.act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('NotificationsBell & focus presence helpers', () => {
  it('allows /app/profile and /app/focus notification action URLs and blocks unsafe paths', () => {
    expect(sanitizeNotificationActionUrl('/app/profile')).toBe('/app/profile')
    expect(sanitizeNotificationActionUrl('/app/profile#friends')).toBe('/app/profile#friends')
    expect(sanitizeNotificationActionUrl('/app/focus')).toBe('/app/focus')
    expect(sanitizeNotificationActionUrl('/app/squad')).toBe('/app/squad')
    expect(sanitizeNotificationActionUrl('https://evil.example')).toBe('/app')
  })

  it('counts pending friend & squad requests in the bell badge', () => {
    state.friends = [
      {
        friendshipId: 'f1',
        relationship: 'incoming',
        handle: 'zola_dev',
        level: 4,
        streak: 6,
        inSquad: false,
        squadName: null,
        isFocusing: false,
        focusMode: null,
        avatarUrl: null,
        avatarPreset: null,
        createdAt: new Date().toISOString(),
        respondedAt: null,
      },
    ]
    state.squadInvites = [
      {
        id: 'inv-1',
        direction: 'incoming',
        squadName: 'Study Crew',
        inviterHandle: 'thandi_m',
        inviteeHandle: 'night_owl',
        memberCount: 3,
        isFull: false,
        createdAt: new Date().toISOString(),
      },
    ]

    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    React.act(() => {
      root!.render(
        <MemoryRouter>
          <NotificationsBell />
        </MemoryRouter>,
      )
    })

    const trigger = container.querySelector('button[aria-label]')!
    expect(trigger.getAttribute('aria-label')).toBe('Notifications, 2 unread')
  })

  it('reads active Pomodoro focus and Deep Work sessions from localStorage and ignores breaks/idle', () => {
    const uid = 'user-1'
    const now = Date.now()
    const startedAtIso = new Date(now - 60_000).toISOString()

    // Running Pomodoro focus -> detected
    localStorage.setItem(
      `studentos.focus.${uid}.state`,
      JSON.stringify({
        phase: 'focus',
        status: 'running',
        startedAtIso,
        endsAt: now + 24 * 60_000,
      }),
    )
    expect(readActiveLocalFocus(uid, now)).toEqual({
      mode: 'pomodoro',
      startedAt: startedAtIso,
      endsAt: new Date(now + 24 * 60_000).toISOString(),
    })

    // Short break -> not focusing
    localStorage.setItem(
      `studentos.focus.${uid}.state`,
      JSON.stringify({
        phase: 'short_break',
        status: 'running',
        startedAtIso,
        endsAt: now + 5 * 60_000,
      }),
    )
    expect(readActiveLocalFocus(uid, now)).toBeNull()

    // Deep work running -> detected
    localStorage.setItem(
      `studentos.focus.${uid}.deepwork`,
      JSON.stringify({ startedAt: now - 120_000, distractions: 0 }),
    )
    expect(readActiveLocalFocus(uid, now)).toEqual({
      mode: 'deep_work',
      startedAt: new Date(now - 120_000).toISOString(),
      endsAt: null,
    })
  })
})
