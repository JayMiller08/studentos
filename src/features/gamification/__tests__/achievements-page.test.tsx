// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import axe from 'axe-core'
import * as React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BADGES } from '@/services/gamification-service'
import type { Achievement, Profile } from '@/types/models'

const mockAchievements: Achievement[] = [
  {
    id: 'a1',
    user_id: 'u1',
    badge_id: 'first-pomodoro',
    unlocked_at: '2026-11-20T10:00:00Z',
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:00:00Z',
  },
  {
    id: 'a2',
    user_id: 'u1',
    badge_id: 'night-owl',
    unlocked_at: '2026-12-18T23:45:00Z',
    created_at: '2026-12-18T23:45:00Z',
    updated_at: '2026-12-18T23:45:00Z',
  },
]

const mockProfile = {
  id: 'u1',
  xp: 2480,
  level: 5,
  current_streak: 12,
  longest_streak: 21,
  last_active_date: null,
  streak_freezes: 2,
} as Profile

vi.mock('@/app/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'demo@studentos.edu' },
    profile: mockProfile,
    refreshProfile: vi.fn(),
  }),
}))

vi.mock('@/features/gamification/hooks', () => ({
  useAchievements: () => ({ data: mockAchievements }),
}))

vi.mock('@/hooks/use-award-xp', () => ({
  useSyncBadges: () => vi.fn(async () => undefined),
}))

const { AchievementsPage } = await import('@/features/gamification/achievements-page')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLElement | null = null

afterEach(() => {
  React.act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

function renderPage(): HTMLElement {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  React.act(() => {
    root!.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AchievementsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  return container
}

describe('AchievementsPage hidden achievements', () => {
  it('conceals locked hidden badge details and reveals discovered ones with no serious a11y violations', async () => {
    const el = renderPage()
    const text = el.textContent ?? ''

    // Discovered secret badge reveals its full identity
    expect(text).toContain('Hidden Achievements')
    expect(text).toContain('Midnight Scholar')
    expect(text).toContain('Secret')
    expect(text).toContain(`1 of ${BADGES.filter((b) => b.hidden).length} discovered`)

    // Locked secret badges NEVER leak their real name or description into the DOM
    const lockedHidden = BADGES.filter((b) => b.hidden && b.id !== 'night-owl')
    for (const badge of lockedHidden) {
      expect(text, `leaked hidden badge name: ${badge.name}`).not.toContain(badge.name)
      expect(text, `leaked hidden badge description: ${badge.description}`).not.toContain(badge.description)
    }
    expect(el.querySelectorAll('[data-badge-state="hidden"]').length).toBe(lockedHidden.length)
    expect(el.querySelectorAll('[data-badge-state="discovered"]').length).toBe(1)

    const results = await axe.run(el, { rules: { 'color-contrast': { enabled: false } } })
    const serious = results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.help}`)
    expect(serious).toEqual([])
  }, 15_000)
})
