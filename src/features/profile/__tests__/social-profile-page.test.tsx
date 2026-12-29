// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import axe from 'axe-core'
import * as React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { FriendEntry, FriendStatusResult } from '@/services/friends-service'
import type { MySquad, PublicProfilePreview } from '@/services/squad-service'
import type { Profile } from '@/types/models'

const mockState = {
  status: 'authenticated' as 'authenticated' | 'unauthenticated',
  profile: null as Profile | null,
  publicProfile: null as PublicProfilePreview | null,
  mySquad: null as MySquad | null,
  friends: [] as FriendEntry[],
  friendStatus: { relationship: 'none', friendshipId: null } as FriendStatusResult,
  sendKudos: vi.fn(),
  sendNudge: vi.fn(),
  sendInvite: vi.fn(),
  sendFriendRequest: vi.fn(),
  respondFriendRequest: vi.fn(),
  cancelFriendRequest: vi.fn(),
  removeFriend: vi.fn(),
  updateProfile: vi.fn(),
  setHandle: vi.fn(),
}

vi.mock('@/app/providers/auth-provider', () => ({
  useAuth: () => ({
    status: mockState.status,
    user: mockState.status === 'authenticated' ? { id: 'u1', email: 'secret@example.com' } : null,
    profile: mockState.profile,
    isDemo: true,
    updateProfile: mockState.updateProfile,
    refreshProfile: vi.fn(),
    retryProfile: vi.fn(),
  }),
}))

vi.mock('@/features/squad/hooks', () => ({
  SQUAD_REFRESH_MS: 60_000,
  usePublicProfile: () => ({ data: mockState.publicProfile, isLoading: false, isError: false }),
  useMySquad: () => ({ data: mockState.mySquad, isLoading: false, isError: false }),
  useSquadBoard: () => ({ data: [], isLoading: false, isError: false }),
  useSquadInvitations: () => ({ data: [], isLoading: false, isError: false }),
  useSetProfileHandle: () => ({ mutate: mockState.setHandle, isPending: false }),
  useSendSquadInvite: () => ({ mutate: mockState.sendInvite, isPending: false }),
  useSendSquadNudge: () => ({ mutate: mockState.sendNudge, isPending: false }),
}))

vi.mock('@/features/friends/hooks', () => ({
  useMyFriends: () => ({ data: mockState.friends, isLoading: false, isError: false }),
  useFriendStatus: () => ({ data: mockState.friendStatus, isLoading: false, isError: false }),
  useSendFriendRequest: () => ({ mutate: mockState.sendFriendRequest, isPending: false }),
  useRespondFriendRequest: () => ({ mutate: mockState.respondFriendRequest, isPending: false }),
  useCancelFriendRequest: () => ({ mutate: mockState.cancelFriendRequest, isPending: false }),
  useRemoveFriend: () => ({ mutate: mockState.removeFriend, isPending: false }),
}))

vi.mock('@/features/profile/hooks', () => ({
  useSendProfileKudos: () => ({ mutate: mockState.sendKudos, isPending: false }),
  useUpdateSocialProfile: () => ({ mutate: mockState.updateProfile, isPending: false }),
}))

vi.mock('@/features/gamification/hooks', () => ({
  useAchievements: () => ({
    data: [
      { id: 'a1', user_id: 'u1', badge_id: 'first-pomodoro', unlocked_at: '2026-11-20T10:00:00Z', created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' },
      { id: 'a2', user_id: 'u1', badge_id: 'streak-7', unlocked_at: '2026-12-10T10:00:00Z', created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:00:00Z' },
    ],
  }),
}))

const { MyProfilePage } = await import('@/features/profile/my-profile-page')
const { PublicProfilePage } = await import('@/features/squad/public-profile-page')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'u1',
    email: 'secret@example.com',
    handle: 'night_owl',
    full_name: 'Ayanda Secret Name',
    avatar_url: null,
    avatar_preset: 'moon--aurora',
    banner_theme: 'aurora',
    bio: 'Building daily focus habits.',
    status_emoji: '🎧',
    status_text: 'Grinding algorithms',
    university: 'UCT',
    degree: 'CS',
    semester: 2,
    timezone: 'UTC',
    goals: ['focus'],
    role: 'student',
    plan: 'free',
    xp: 2480,
    level: 5,
    current_streak: 12,
    longest_streak: 21,
    last_active_date: null,
    streak_freezes: 2,
    onboarding_completed: true,
    tours_seen: [],
    tour_replay_hint: false,
    notification_prefs: {
      habits: true,
      study_reminders: true,
      streaks: true,
      squads: true,
      share_focus_status: true,
      email_digest: false,
      push_enabled: false,
    },
    language: 'en',
    pinned_badges: ['first-pomodoro', 'streak-7'],
    profile_visibility: {
      show_heatmap: true,
      show_badges: true,
      show_focus_hours: true,
      show_activity: true,
    },
    created_at: '2026-09-01T10:00:00Z',
    updated_at: '2026-12-20T10:00:00Z',
    ...overrides,
  }
}

function makePublic(overrides: Partial<PublicProfilePreview> = {}): PublicProfilePreview {
  return {
    handle: 'thandi_m',
    level: 6,
    xp: 3120,
    streak: 9,
    longestStreak: 18,
    inSquad: true,
    squadName: 'Focus Crew',
    squadMemberCount: 4,
    isMe: false,
    isSquadmate: true,
    joinedAt: '2026-09-10T10:00:00Z',
    avatarUrl: null,
    avatarPreset: 'flame--ember',
    bannerTheme: 'ember',
    bio: 'Engineering student protecting my streak.',
    statusEmoji: '🍅',
    statusText: 'Deep in a 25/5 block',
    goals: ['focus', 'accountability'],
    visibility: {
      show_heatmap: true,
      show_badges: true,
      show_focus_hours: true,
      show_activity: true,
    },
    isFocusing: true,
    focusMode: 'pomodoro',
    focusStartedAt: '2026-12-23T19:00:00Z',
    focusEndsAt: '2026-12-23T19:25:00Z',
    weekFocusMinutes: 225,
    totalFocusMinutes: 940,
    pinnedBadges: ['first-pomodoro', 'streak-7'],
    unlockedBadges: [
      { badgeId: 'first-pomodoro', unlockedAt: '2026-10-01T10:00:00Z' },
      { badgeId: 'streak-7', unlockedAt: '2026-12-10T10:00:00Z' },
    ],
    heatmap: [{ date: '2026-12-22', level: 3 }],
    kudosCounts: { fire: 4, clap: 2, bolt: 1, target: 0, total: 7 },
    viewerKudosToday: null,
    recentMilestones: [
      {
        kind: 'kudos',
        id: 'k1',
        badgeId: null,
        kudosKind: 'fire',
        senderHandle: 'lebo_k',
        at: '2026-12-23T12:00:00Z',
      },
    ],
    squadMates: [
      {
        handle: 'lebo_k',
        level: 4,
        streak: 4,
        isFocusing: false,
        focusMode: null,
        avatarUrl: null,
        avatarPreset: 'headset--mint',
      },
    ],
    ...overrides,
  }
}

let root: Root | null = null
let container: HTMLElement | null = null

beforeEach(() => {
  mockState.status = 'authenticated'
  mockState.profile = makeProfile()
  mockState.publicProfile = makePublic()
  mockState.mySquad = {
    id: 's1',
    name: 'Focus Crew',
    joinCode: 'ABCDEFGH',
    role: 'owner',
    handle: 'night_owl',
    memberCount: 4,
  }
  mockState.friends = [
    {
      friendshipId: 'f1',
      relationship: 'friend',
      handle: 'thandi_m',
      level: 6,
      streak: 9,
      inSquad: true,
      squadName: 'Focus Crew',
      isFocusing: true,
      focusMode: 'pomodoro',
      avatarUrl: null,
      avatarPreset: 'flame--ember',
      createdAt: '2026-12-10T10:00:00Z',
      respondedAt: '2026-12-10T10:00:00Z',
    },
    {
      friendshipId: 'f2',
      relationship: 'incoming',
      handle: 'zola_dev',
      level: 4,
      streak: 6,
      inSquad: false,
      squadName: null,
      isFocusing: false,
      focusMode: null,
      avatarUrl: null,
      avatarPreset: 'code--cosmic',
      createdAt: '2026-12-22T10:00:00Z',
      respondedAt: null,
    },
  ]
  mockState.friendStatus = { relationship: 'none', friendshipId: null }
  mockState.sendKudos.mockReset()
  mockState.sendNudge.mockReset()
  mockState.sendInvite.mockReset()
  mockState.sendFriendRequest.mockReset()
  mockState.respondFriendRequest.mockReset()
  mockState.cancelFriendRequest.mockReset()
  mockState.removeFriend.mockReset()
  mockState.updateProfile.mockReset()
  mockState.setHandle.mockReset()
})

afterEach(() => {
  React.act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

function renderRoute(element: React.ReactNode, initialEntry: string, routePath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  React.act(() => {
    root!.render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path={routePath} element={element} />
              <Route path="*" element={<div />} />
            </Routes>
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    )
  })
  return container
}

async function seriousViolations(element: HTMLElement) {
  const results = await axe.run(element, { rules: { 'color-contrast': { enabled: false } } })
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help}`)
}

describe('MyProfilePage', () => {
  it('renders banner, status, bio, heatmap, trophies, and has no serious a11y violations', async () => {
    mockState.publicProfile = makePublic({
      handle: 'night_owl',
      isMe: true,
      isSquadmate: false,
      bio: 'Building daily focus habits.',
      statusEmoji: '🎧',
      statusText: 'Grinding algorithms',
    })
    const el = renderRoute(<MyProfilePage />, '/app/profile', '/app/profile')
    expect(el.textContent).toContain('@night_owl')
    expect(el.textContent).toContain('Grinding algorithms')
    expect(el.textContent).toContain('12-week consistency')
    expect(el.textContent).toContain('Trophy showcase')
    expect(el.textContent).toContain('Customize')
    expect(el.textContent).not.toContain('secret@example.com')
    expect(el.textContent).not.toContain('Ayanda Secret Name')
    expect(await seriousViolations(el)).toEqual([])
  }, 15_000)

  it('toggles visitor preview mode and respects hidden section visibility', () => {
    mockState.profile = makeProfile({
      profile_visibility: {
        show_heatmap: false,
        show_badges: true,
        show_focus_hours: false,
        show_activity: true,
      },
    })
    mockState.publicProfile = makePublic({
      handle: 'night_owl',
      isMe: true,
      visibility: {
        show_heatmap: false,
        show_badges: true,
        show_focus_hours: false,
        show_activity: true,
      },
    })
    const el = renderRoute(<MyProfilePage />, '/app/profile', '/app/profile')
    // Owner mode still sees the heatmap
    expect(el.textContent).toContain('12-week consistency')

    const previewBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Preview'),
    )!
    React.act(() => previewBtn.click())

    expect(el.textContent).toContain('Previewing as a logged-out visitor')
    expect(el.textContent).not.toContain('12-week consistency')
    expect(el.textContent).not.toContain('Only you')
    expect(el.textContent).not.toContain('Friend requests')
    expect(el.textContent).toContain('Private')
  })

  it('shows private Friends section only to the owner and lets them accept/decline incoming requests', () => {
    mockState.publicProfile = makePublic({
      handle: 'night_owl',
      isMe: true,
      isSquadmate: false,
    })
    const el = renderRoute(<MyProfilePage />, '/app/profile', '/app/profile')
    expect(el.textContent).toContain('Friends')
    expect(el.textContent).toContain('Only you')
    expect(el.textContent).toContain('@thandi_m')
    expect(el.textContent).toContain('@zola_dev')

    const acceptBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.trim() === 'Accept',
    )!
    React.act(() => acceptBtn.click())
    expect(mockState.respondFriendRequest).toHaveBeenCalledWith({
      friendshipId: 'f2',
      action: 'accept',
    })

    const declineBtn = el.querySelector<HTMLButtonElement>(
      'button[aria-label="Decline friend request from @zola_dev"]',
    )!
    React.act(() => declineBtn.click())
    expect(mockState.respondFriendRequest).toHaveBeenCalledWith({
      friendshipId: 'f2',
      action: 'decline',
    })
  })

  it('offers icon and color selection with no image upload input in Customize dialog', () => {
    const el = renderRoute(<MyProfilePage />, '/app/profile', '/app/profile')
    const customizeBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Customize'),
    )!
    React.act(() => customizeBtn.click())

    expect(document.body.querySelector('input[type="file"]')).toBeNull()
    expect(document.body.textContent).not.toContain('Upload photo')
    expect(document.body.querySelector('[aria-label="Profile icon"]')).not.toBeNull()
    expect(document.body.querySelector('[aria-label="Icon color"]')).not.toBeNull()
    expect(document.body.querySelectorAll('[aria-label="Profile icon"] [role="radio"]').length).toBe(24)
    expect(document.body.querySelectorAll('[aria-label="Icon color"] [role="radio"]').length).toBe(7)
  })

  it('shows an edit button next to the username to change it and hides it in visitor preview', () => {
    mockState.publicProfile = makePublic({
      handle: 'night_owl',
      isMe: true,
      isSquadmate: false,
    })
    const el = renderRoute(<MyProfilePage />, '/app/profile', '/app/profile')

    const editBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Edit username"]')
    expect(editBtn).not.toBeNull()

    React.act(() => editBtn!.click())
    expect(document.body.textContent).toContain('Edit username')

    const input = document.body.querySelector<HTMLInputElement>('input[placeholder="e.g. night_owl"]')!
    expect(input.value).toBe('night_owl')

    // Invalid handle shows validation error instead of calling mutation
    const nativeInputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    React.act(() => {
      nativeInputSetter.call(input, 'a')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const form = input.closest('form')!
    React.act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('3 to 20')
    expect(mockState.setHandle).not.toHaveBeenCalled()

    // Valid handle strips leading @ and submits
    React.act(() => {
      nativeInputSetter.call(input, '@study_pro')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    React.act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(mockState.setHandle).toHaveBeenCalledWith(
      'study_pro',
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    )

    // Close dialog and verify visitor preview hides edit button
    const cancelBtn = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent?.trim() === 'Cancel',
    )!
    React.act(() => cancelBtn.click())

    const previewBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Preview'),
    )!
    React.act(() => previewBtn.click())
    expect(el.querySelector('button[aria-label="Edit username"]')).toBeNull()
  })

  it('shows a Set up username button next to the placeholder handle when no handle is claimed', () => {
    mockState.profile = makeProfile({ handle: null })
    mockState.publicProfile = null
    const el = renderRoute(<MyProfilePage />, '/app/profile', '/app/profile')

    expect(el.textContent).toContain('@you')
    const setupBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Set up username"]')
    expect(setupBtn).not.toBeNull()

    React.act(() => setupBtn!.click())
    expect(document.body.textContent).toContain('Set up your username')

    const dialog = document.body.querySelector('[role="dialog"]')!
    const input = dialog.querySelector<HTMLInputElement>('input[placeholder="e.g. night_owl"]')!
    const nativeInputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    React.act(() => {
      nativeInputSetter.call(input, 'fresh_handle')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const form = input.closest('form')!
    React.act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(mockState.setHandle).toHaveBeenCalledWith(
      'fresh_handle',
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    )
  })
})

describe('PublicProfilePage', () => {
  it('renders teammate live focus state, clickable squadmates, kudos bar, and zero PII', async () => {
    const el = renderRoute(<PublicProfilePage />, '/u/thandi_m', '/u/:handle')
    expect(el.textContent).toContain('@thandi_m')
    expect(el.querySelector('button[aria-label="Edit username"]')).toBeNull()
    expect(el.querySelector('button[aria-label="Set up username"]')).toBeNull()
    expect(el.textContent).toContain('Focusing')
    expect(el.textContent).toContain('Nudge')
    expect(el.textContent).toContain('@lebo_k')
    expect(el.textContent).not.toContain('secret@example.com')
    expect(el.textContent).not.toContain('Ayanda Secret Name')

    const fireBtn = [...el.querySelectorAll('button')].find((b) =>
      b.getAttribute('aria-label')?.startsWith('Send fire'),
    )!
    React.act(() => fireBtn.click())
    expect(mockState.sendKudos).toHaveBeenCalledWith('fire')
    expect(await seriousViolations(el)).toEqual([])
  }, 15_000)

  it('shows Invite button for a peer not in a squad', () => {
    mockState.publicProfile = makePublic({
      handle: 'zola_dev',
      inSquad: false,
      squadName: null,
      squadMemberCount: 0,
      isSquadmate: false,
      squadMates: [],
      isFocusing: false,
    })
    const el = renderRoute(<PublicProfilePage />, '/u/zola_dev', '/u/:handle')
    const inviteBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Invite to Focus Crew'),
    )!
    React.act(() => inviteBtn.click())
    expect(mockState.sendInvite).toHaveBeenCalledWith('zola_dev', expect.objectContaining({ onError: expect.any(Function) }))
  })

  it('hides squadmates handles from logged-out visitors', () => {
    mockState.status = 'unauthenticated'
    mockState.profile = null
    mockState.publicProfile = makePublic({ squadMates: [] })
    const el = renderRoute(<PublicProfilePage />, '/u/thandi_m', '/u/:handle')
    expect(el.textContent).toContain('Focus Crew')
    expect(el.textContent).toContain('to browse squadmates')
    expect(el.textContent).toContain('Sign in to connect')
    expect(el.textContent).not.toContain('Only you')
  })

  it('never renders the private Friends list on another user public profile, but shows Add friend action', () => {
    const el = renderRoute(<PublicProfilePage />, '/u/thandi_m', '/u/:handle')
    expect(el.textContent).not.toContain('Only you')
    expect(el.textContent).not.toContain('Private section')
    const addFriendBtn = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Add friend'),
    )!
    React.act(() => addFriendBtn.click())
    expect(mockState.sendFriendRequest).toHaveBeenCalledWith('thandi_m')
  })
})
