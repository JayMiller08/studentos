import { useQueryClient } from '@tanstack/react-query'
import * as React from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/app/providers/auth-provider'
import { announceStreak } from '@/features/gamification/announce-streak'
import { queryKeys } from '@/lib/query-keys'
import { gamificationService, type BadgeScope, type XpEvent } from '@/services/gamification-service'
import type { BadgeDef, Profile } from '@/types/models'

/**
 * Tell the user what they earned, and refresh everything that shows it.
 */
function useCelebrate() {
  const { user, profile, refreshProfile } = useAuth()
  const queryClient = useQueryClient()

  return React.useCallback(
    (earned: { badges: BadgeDef[]; leveledUpTo: number | null }) => {
      for (const badge of earned.badges) {
        if (badge.hidden) {
          toast(`🔮 Secret badge unlocked: ${badge.name}`, {
            description: `${badge.emoji} ${badge.description}`,
          })
        } else {
          toast(`${badge.emoji} Badge unlocked: ${badge.name}`, { description: badge.description })
        }
      }
      if (earned.leveledUpTo !== null) {
        toast.success(`Level up — you're now level ${earned.leveledUpTo}! 🎉`)
      }
      if (user) {
        if (earned.badges.length > 0) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.achievements(user.id) })
          if (profile?.handle) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.publicProfile(profile.handle) })
          }
        }
        void queryClient.invalidateQueries({ queryKey: queryKeys.squad(user.id) })
      }
      void refreshProfile()
    },
    [user, profile?.handle, refreshProfile, queryClient],
  )
}

/**
 * Report an activity and celebrate what it earned. Never blocks or fails the
 * action that triggered it. Uses a ref to track the latest profile snapshot so
 * rapid back-to-back calls (e.g. checking off several habits) never fire
 * duplicate "Level up" toasts from a stale closure.
 */
export function useAwardXp() {
  const { user, profile } = useAuth()
  const celebrate = useCelebrate()
  const profileRef = React.useRef<Profile | null>(profile)

  React.useEffect(() => {
    profileRef.current = profile
  }, [profile])

  return React.useCallback(
    async (event: XpEvent, sourceId: string) => {
      const currentProfile = profileRef.current
      if (!user || !currentProfile) return
      try {
        const result = await gamificationService.award(user.id, currentProfile, event, sourceId)
        if (profileRef.current) {
          profileRef.current = {
            ...profileRef.current,
            xp: result.totalXp,
            level: result.level,
            ...(result.streak ? result.streak.patch : {}),
          }
        }
        announceStreak(result.streak)
        celebrate({ badges: result.unlockedBadges, leveledUpTo: result.leveledUpTo })
      } catch (error) {
        console.error('[gamification]', error)
      }
    },
    [user, celebrate],
  )
}

/**
 * Check & unlock any newly earned badges (including hidden social/passive badges)
 * without recording a new XP event. Never blocks or fails the caller.
 */
export function useSyncBadges() {
  const { user, profile } = useAuth()
  const celebrate = useCelebrate()
  const profileRef = React.useRef<Profile | null>(profile)

  React.useEffect(() => {
    profileRef.current = profile
  }, [profile])

  return React.useCallback(
    async (scopes?: BadgeScope[]) => {
      const currentProfile = profileRef.current
      if (!user || !currentProfile) return
      try {
        const result = await gamificationService.syncBadges(user.id, currentProfile, scopes)
        if (result.unlockedBadges.length > 0 || result.leveledUpTo !== null) {
          if (profileRef.current) {
            profileRef.current = {
              ...profileRef.current,
              xp: result.totalXp,
              level: result.level,
            }
          }
          celebrate({ badges: result.unlockedBadges, leveledUpTo: result.leveledUpTo })
        }
      } catch (error) {
        console.error('[gamification]', error)
      }
    },
    [user, celebrate],
  )
}
