// @vitest-environment jsdom
import * as React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_NOTIFICATION_PREFS, type Profile } from '@/types/models'

const updateProfileMock = vi.fn(async () => undefined)
const subscribeMock = vi.fn(async () => ({ endpoint: 'https://push.example/1' }))
const toastSuccessMock = vi.fn()
const toastErrorMock = vi.fn()

let mockProfile: Profile | null = null
let mockActiveTour: string | null = null
let mockWebPushConfigured = true
let mockSupportState: 'supported' | 'ios-install-required' | 'unsupported' = 'supported'
let mockPermission: NotificationPermission | 'unsupported' = 'default'

vi.mock('@/app/providers/auth-provider', () => ({
  useAuth: () => ({
    user: mockProfile ? { id: mockProfile.id, email: mockProfile.email } : null,
    profile: mockProfile,
    updateProfile: updateProfileMock,
  }),
}))

vi.mock('@/features/tour/tour-provider', () => ({
  useTour: () => ({
    activeTour: mockActiveTour,
  }),
}))

vi.mock('@/lib/env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/env')>()
  return {
    ...actual,
    get isWebPushConfigured() {
      return mockWebPushConfigured
    },
  }
})

vi.mock('@/services/push-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/push-service')>()
  return {
    ...actual,
    getPushSupportState: () => mockSupportState,
    getNotificationPermission: () => mockPermission,
    pushService: {
      subscribeCurrentDevice: () => subscribeMock(),
    },
  }
})

vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}))

const { PushOptInDialog } = await import('@/features/notifications/push-opt-in-dialog')
const { clearPushPromptSession } = await import('@/services/push-service')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLElement | null = null

function makeProfile(overrides?: Partial<Profile>): Profile {
  return {
    id: 'user-1',
    email: 'student@example.edu',
    full_name: 'Alex',
    avatar_url: null,
    university: null,
    degree: null,
    semester: null,
    timezone: 'UTC',
    goals: [],
    role: 'student',
    plan: 'free',
    xp: 100,
    level: 2,
    current_streak: 3,
    longest_streak: 3,
    last_active_date: null,
    onboarding_completed: true,
    tours_seen: [],
    tour_replay_hint: false,
    notification_prefs: { ...DEFAULT_NOTIFICATION_PREFS, push_enabled: false },
    language: 'en',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  updateProfileMock.mockClear()
  subscribeMock.mockClear()
  toastSuccessMock.mockClear()
  toastErrorMock.mockClear()
  mockActiveTour = null
  mockWebPushConfigured = true
  mockSupportState = 'supported'
  mockPermission = 'default'
  mockProfile = makeProfile()
})

afterEach(() => {
  React.act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

function renderDialog() {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  React.act(() => {
    root!.render(<PushOptInDialog />)
  })
}

describe('PushOptInDialog', () => {
  it('opens on login when push notifications are off', () => {
    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })

    const dialog = document.body.querySelector('[data-slot="dialog-content"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('Turn on push notifications')
    expect(dialog?.textContent).toContain('Enable push notifications')
  })

  it('does not open when push notifications are already enabled', () => {
    mockProfile = makeProfile({
      notification_prefs: { ...DEFAULT_NOTIFICATION_PREFS, push_enabled: true },
    })

    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull()
  })

  it('does not open when browser notification permission is denied', () => {
    mockPermission = 'denied'

    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull()
  })

  it('enables push notifications and saves profile preference on click', async () => {
    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })

    const buttons = Array.from(document.body.querySelectorAll('button'))
    const enableBtn = buttons.find((b) => b.textContent?.includes('Enable push notifications'))
    expect(enableBtn).toBeDefined()

    await React.act(async () => {
      enableBtn!.click()
    })

    expect(subscribeMock).toHaveBeenCalledTimes(1)
    expect(updateProfileMock).toHaveBeenCalledWith({
      notification_prefs: expect.objectContaining({ push_enabled: true }),
    })
    expect(toastSuccessMock).toHaveBeenCalledWith('Push notifications enabled on this device')
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull()
  })

  it('dismisses for the session on Not now and re-opens after clearPushPromptSession', () => {
    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })

    const buttons = Array.from(document.body.querySelectorAll('button'))
    const dismissBtn = buttons.find((b) => b.textContent?.trim() === 'Not now')
    expect(dismissBtn).toBeDefined()

    React.act(() => {
      dismissBtn!.click()
    })
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull()

    // Re-mounting in the same session stays dismissed.
    React.act(() => root?.unmount())
    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull()

    // Clearing session marker (as on sign-out) allows showing again on next login.
    clearPushPromptSession('user-1')
    React.act(() => root?.unmount())
    renderDialog()
    React.act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(document.body.querySelector('[data-slot="dialog-content"]')).not.toBeNull()
  })
})
