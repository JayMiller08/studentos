import { describe, expect, it } from 'vitest'
import { badgeProgress } from '@/features/dashboard/progress'
import type { BadgeDef } from '@/types/models'

describe('badgeProgress', () => {
  const catalog: BadgeDef[] = [
    { id: 'one', name: 'One', description: '', emoji: '1️⃣', xp_reward: 0 },
    { id: 'two', name: 'Two', description: '', emoji: '2️⃣', xp_reward: 0 },
    { id: 'three', name: 'Three', description: '', emoji: '3️⃣', xp_reward: 0 },
    { id: 'four', name: 'Four', description: '', emoji: '4️⃣', xp_reward: 0 },
  ]

  it('counts against the catalogue', () => {
    expect(badgeProgress([], catalog)).toEqual({ unlocked: 0, total: 4, latest: [] })
  })

  it('lists the most recently earned first, three at most', () => {
    const result = badgeProgress(
      [
        { badge_id: 'one', unlocked_at: '2026-09-01T00:00:00Z' },
        { badge_id: 'four', unlocked_at: '2026-09-20T00:00:00Z' },
        { badge_id: 'two', unlocked_at: '2026-09-10T00:00:00Z' },
        { badge_id: 'three', unlocked_at: '2026-09-15T00:00:00Z' },
      ],
      catalog,
    )
    expect(result.unlocked).toBe(4)
    expect(result.latest.map((badge) => badge.id)).toEqual(['four', 'three', 'two'])
  })

  it('ignores a retired badge so it cannot inflate the count', () => {
    const result = badgeProgress(
      [
        { badge_id: 'one', unlocked_at: '2026-09-01T00:00:00Z' },
        { badge_id: 'first-assignment', unlocked_at: '2026-09-02T00:00:00Z' },
      ],
      catalog,
    )
    expect(result).toMatchObject({ unlocked: 1, total: 4 })
  })

  it('counts a badge once even if it was somehow recorded twice', () => {
    const result = badgeProgress(
      [
        { badge_id: 'one', unlocked_at: '2026-09-01T00:00:00Z' },
        { badge_id: 'one', unlocked_at: '2026-09-05T00:00:00Z' },
      ],
      catalog,
    )
    expect(result.unlocked).toBe(1)
  })
})
