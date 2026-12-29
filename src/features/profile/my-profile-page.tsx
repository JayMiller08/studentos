import { useQuery } from '@tanstack/react-query'
import { Eye, Loader2, Sparkles } from 'lucide-react'
import * as React from 'react'
import { useAuth } from '@/app/providers/auth-provider'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { HeroCard } from '@/components/ui/hero-card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CardSkeleton } from '@/components/ui/page-skeleton'
import { useAchievements } from '@/features/gamification/hooks'
import { CustomizeProfileDialog } from '@/features/profile/customize-profile-dialog'
import { EditHandleDialog } from '@/features/profile/edit-handle-dialog'
import { ProfileFriendsCard } from '@/features/profile/profile-friends-card'
import { SocialProfileView } from '@/features/profile/social-profile-view'
import { useMySquad, usePublicProfile, useSetProfileHandle, useSquadBoard } from '@/features/squad/hooks'
import { activityLevel, normalizeBannerTheme, normalizeVisibility } from '@/lib/profile-social'
import { queryKeys } from '@/lib/query-keys'
import { handleProblem, studyWeek } from '@/lib/squads'
import { effectiveStreak } from '@/lib/streak'
import { toDateKey } from '@/lib/utils'
import { focusService } from '@/services/focus-service'
import type { PublicProfilePreview } from '@/services/squad-service'

function ClaimHandleBanner() {
  const setHandleMutation = useSetProfileHandle()
  const inputId = React.useId()
  const [draft, setDraft] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)

  function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const clean = draft.replace(/^@/, '').trim()
    const problem = handleProblem(clean)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setHandleMutation.mutate(clean, {
      onError: (err) => setError(err instanceof Error ? err.message : 'Could not claim handle.'),
    })
  }

  return (
    <HeroCard tone="primary">
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="font-display flex items-center gap-2 text-lg font-semibold">
            <Sparkles aria-hidden className="text-primary size-4" /> Claim your public @handle
          </p>
          <p className="text-muted-foreground text-sm">
            Unlock your shareable social profile link, QR pass, and peer kudos — real name and
            email stay private.
          </p>
        </div>
        <form onSubmit={onSubmit} noValidate className="w-full space-y-1.5 sm:max-w-xs">
          <Label htmlFor={inputId} className="sr-only">
            Choose your handle
          </Label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. night_owl"
            />
            <Button type="submit" disabled={setHandleMutation.isPending}>
              {setHandleMutation.isPending ? <Loader2 className="animate-spin" /> : null}
              Claim
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          ) : null}
        </form>
      </CardContent>
    </HeroCard>
  )
}

export function MyProfilePage() {
  const { user, profile } = useAuth()
  const handle = profile?.handle?.trim() || null

  const publicQuery = usePublicProfile(handle)
  const { data: achievements = [] } = useAchievements()
  const mySquad = useMySquad()
  const board = useSquadBoard(Boolean(mySquad.data), { poll: false })
  const sessionsQuery = useQuery({
    queryKey: queryKeys.studySessions(user?.id ?? ''),
    queryFn: () => focusService.listSessions(user!.id),
    enabled: Boolean(user?.id) && !handle,
  })

  const [previewAsVisitor, setPreviewAsVisitor] = React.useState(false)
  const [customizeOpen, setCustomizeOpen] = React.useState(false)
  const [customizeTab, setCustomizeTab] = React.useState<'identity' | 'status' | 'showcase'>('identity')
  const [editHandleOpen, setEditHandleOpen] = React.useState(false)

  const openCustomize = React.useCallback((tab: 'identity' | 'status' | 'showcase' = 'identity') => {
    setCustomizeTab(tab)
    setCustomizeOpen(true)
  }, [])

  // Build fallback preview when the user hasn't claimed a handle yet (or while refreshing).
  const fallbackData = React.useMemo<PublicProfilePreview | null>(() => {
    if (!profile) return null
    const sessions = sessionsQuery.data ?? []
    const week = studyWeek()
    const totalFocusMinutes = sessions.reduce((sum, s) => sum + Math.max(0, s.minutes), 0)
    const weekFocusMinutes = sessions
      .filter((s) => {
        const ms = Date.parse(s.started_at)
        return ms >= week.start.getTime() && ms < week.end.getTime()
      })
      .reduce((sum, s) => sum + Math.max(0, s.minutes), 0)

    const minsByDay = new Map<string, number>()
    for (const s of sessions) {
      if (s.minutes <= 0) continue
      const key = toDateKey(new Date(s.started_at))
      minsByDay.set(key, (minsByDay.get(key) ?? 0) + s.minutes)
    }
    const heatmap = [...minsByDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, mins]) => ({ date, level: activityLevel(mins, 0) }))
      .filter((pt) => pt.level > 0)

    const meOnBoard = (board.data ?? []).find((row) => row.isMe)
    const squadMates = (board.data ?? [])
      .filter((row) => !row.isMe)
      .map((row) => ({
        handle: row.handle,
        level: 1,
        streak: row.streak,
        isFocusing: row.isFocusing,
        focusMode: row.focusMode,
        avatarUrl: null,
        avatarPreset: null,
      }))

    return {
      handle: handle ?? 'you',
      level: profile.level,
      xp: profile.xp,
      streak: effectiveStreak(profile),
      longestStreak: Math.max(profile.longest_streak, effectiveStreak(profile)),
      inSquad: Boolean(mySquad.data),
      squadName: mySquad.data?.name ?? null,
      squadMemberCount: mySquad.data?.memberCount ?? 0,
      isMe: true,
      isSquadmate: false,
      joinedAt: profile.created_at,
      avatarUrl: profile.avatar_url ?? null,
      avatarPreset: profile.avatar_preset ?? null,
      bannerTheme: normalizeBannerTheme(profile.banner_theme),
      bio: profile.bio ?? null,
      statusEmoji: profile.status_emoji ?? null,
      statusText: profile.status_text ?? null,
      goals: profile.goals ?? [],
      visibility: normalizeVisibility(profile.profile_visibility),
      isFocusing: Boolean(meOnBoard?.isFocusing),
      focusMode: meOnBoard?.focusMode ?? null,
      focusStartedAt: meOnBoard?.focusStartedAt ?? null,
      focusEndsAt: meOnBoard?.focusEndsAt ?? null,
      weekFocusMinutes,
      totalFocusMinutes,
      pinnedBadges: (profile.pinned_badges ?? []).slice(0, 3),
      unlockedBadges: achievements.map((a) => ({ badgeId: a.badge_id, unlockedAt: a.unlocked_at })),
      heatmap,
      kudosCounts: { fire: 0, clap: 0, bolt: 0, target: 0, total: 0 },
      viewerKudosToday: null,
      recentMilestones: achievements.slice(0, 8).map((a) => ({
        kind: 'badge' as const,
        id: a.id,
        badgeId: a.badge_id,
        kudosKind: null,
        senderHandle: null,
        at: a.unlocked_at,
      })),
      squadMates,
    }
  }, [profile, handle, sessionsQuery.data, mySquad.data, board.data, achievements])

  // Overlay latest local profile edits instantly while public profile refetches.
  const viewData = React.useMemo<PublicProfilePreview | null>(() => {
    const base = publicQuery.data ?? fallbackData
    if (!base || !profile) return base
    return {
      ...base,
      handle: handle ?? base.handle,
      avatarUrl: profile.avatar_url ?? null,
      avatarPreset: profile.avatar_preset ?? null,
      bannerTheme: normalizeBannerTheme(profile.banner_theme),
      bio: profile.bio ?? null,
      statusEmoji: profile.status_emoji ?? null,
      statusText: profile.status_text ?? null,
      goals: profile.goals ?? base.goals,
      pinnedBadges: (profile.pinned_badges ?? []).slice(0, 3),
      visibility: normalizeVisibility(profile.profile_visibility),
    }
  }, [publicQuery.data, fallbackData, profile, handle])

  const unlockedBadgeIds = React.useMemo(
    () => (viewData?.unlockedBadges ?? []).map((b) => b.badgeId),
    [viewData?.unlockedBadges],
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profile"
        description="Your public handle-only identity, consistency heatmap, and trophy showcase"
      />

      {!handle ? <ClaimHandleBanner /> : null}

      {previewAsVisitor ? (
        <div
          role="status"
          className="bg-primary/10 border-primary/25 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Eye aria-hidden className="text-primary size-4" />
            Previewing as a logged-out visitor — visibility toggles are active.
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => setPreviewAsVisitor(false)}>
            Exit preview
          </Button>
        </div>
      ) : null}

      {handle && publicQuery.isLoading && !viewData ? (
        <CardSkeleton lines={6} />
      ) : viewData && profile ? (
        <SocialProfileView
          data={viewData}
          isOwnerMode
          isAuthenticated
          hasHandle={Boolean(handle)}
          previewAsVisitor={previewAsVisitor}
          friendsSection={<ProfileFriendsCard hasHandle={Boolean(handle)} />}
          onTogglePreview={() => setPreviewAsVisitor((prev) => !prev)}
          onCustomize={openCustomize}
          onEditHandle={() => setEditHandleOpen(true)}
        />
      ) : null}

      {profile ? (
        <>
          <CustomizeProfileDialog
            open={customizeOpen}
            onOpenChange={setCustomizeOpen}
            profile={profile}
            unlockedBadgeIds={unlockedBadgeIds}
            defaultTab={customizeTab}
          />
          <EditHandleDialog
            open={editHandleOpen}
            onOpenChange={setEditHandleOpen}
            currentHandle={handle}
          />
        </>
      ) : null}
    </div>
  )
}
