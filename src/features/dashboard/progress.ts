import { BADGES } from '@/services/gamification-service'
import type { Achievement, BadgeDef } from '@/types/models'

/**
 * Derived progress summaries for the dashboard HUD.
 * Kept free of React so rules are unit-tested directly.
 */

export interface BadgeProgress {
  unlocked: number
  total: number
  /** Most recently earned first. */
  latest: BadgeDef[]
}

export function badgeProgress(
  achievements: Pick<Achievement, 'badge_id' | 'unlocked_at'>[],
  catalog: BadgeDef[] = BADGES,
): BadgeProgress {
  const byId = new Map(catalog.map((badge) => [badge.id, badge]))
  // Only active badges count so retired badges never inflate "X of Y".
  const earned = achievements
    .filter((achievement) => byId.has(achievement.badge_id))
    .sort((a, b) => b.unlocked_at.localeCompare(a.unlocked_at))
  const unique = [...new Map(earned.map((achievement) => [achievement.badge_id, achievement])).values()]
  return {
    unlocked: unique.length,
    total: catalog.length,
    latest: unique.slice(0, 3).map((achievement) => byId.get(achievement.badge_id)!),
  }
}
