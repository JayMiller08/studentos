import { Clock, Flame, ShieldCheck, Sparkles, Star } from 'lucide-react'
import { motion } from 'motion/react'
import * as React from 'react'
import { StatTile } from '@/components/ui/stat-tile'
import { XpBar } from '@/components/ui/xp-bar'
import { ConsistencyHeatmap } from '@/features/profile/consistency-heatmap'
import { KudosBar } from '@/features/profile/kudos-bar'
import { ProfileBannerHeader } from '@/features/profile/profile-banner-header'
import { ProfileMilestonesFeed } from '@/features/profile/profile-milestones-feed'
import { ProfileSquadCard } from '@/features/profile/profile-squad-card'
import { ShareProfileDialog } from '@/features/profile/share-profile-dialog'
import { TrophyShowcase } from '@/features/profile/trophy-showcase'
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion'
import { formatFocusHours } from '@/lib/profile-social'
import type { SquadNudgeKind } from '@/lib/squads'
import { levelProgress } from '@/services/gamification-service'
import type { FriendStatusKind } from '@/services/friends-service'
import type { PublicProfilePreview } from '@/services/squad-service'
import type { ProfileKudosKind } from '@/types/models'

export interface SocialProfileViewProps {
  data: PublicProfilePreview
  isOwnerMode: boolean
  isAuthenticated: boolean
  hasHandle?: boolean
  previewAsVisitor?: boolean
  mySquadName?: string | null
  invited?: boolean
  invitePending?: boolean
  inviteError?: string | null
  kudosPending?: boolean
  nudgePending?: boolean
  friendStatus?: FriendStatusKind
  friendActionPending?: boolean
  friendsSection?: React.ReactNode
  onTogglePreview?: () => void
  onCustomize?: (tab?: 'identity' | 'status' | 'showcase') => void
  onEditHandle?: () => void
  onSendKudos?: (kind: ProfileKudosKind) => void
  onInvite?: () => void
  onNudge?: (kind: SquadNudgeKind) => void
  onAddFriend?: () => void
  onAcceptFriend?: () => void
  onDeclineFriend?: () => void
  onCancelFriend?: () => void
  onRemoveFriend?: () => void
  onRequireAuth?: () => void
}

/**
 * Shared Bento Grid social profile canvas used by both `/app/profile` and `/u/:handle`.
 * Synthesizes Discord identity/presence, GitHub heatmap/pins, Duolingo kudos/trophies,
 * and Strava macro-stats/milestones — strictly handle-only with zero PII.
 */
export function SocialProfileView({
  data,
  isOwnerMode,
  isAuthenticated,
  hasHandle = true,
  previewAsVisitor = false,
  mySquadName,
  invited = false,
  invitePending = false,
  inviteError = null,
  kudosPending = false,
  nudgePending = false,
  friendStatus = 'none',
  friendActionPending = false,
  friendsSection,
  onTogglePreview,
  onCustomize,
  onEditHandle,
  onSendKudos,
  onInvite,
  onNudge,
  onAddFriend,
  onAcceptFriend,
  onDeclineFriend,
  onCancelFriend,
  onRemoveFriend,
  onRequireAuth,
}: SocialProfileViewProps) {
  const reducedMotion = usePrefersReducedMotion()
  const [shareOpen, setShareOpen] = React.useState(false)

  const effectiveOwnerView = isOwnerMode && !previewAsVisitor
  const showHeatmap = effectiveOwnerView || data.visibility.show_heatmap
  const showBadges = effectiveOwnerView || data.visibility.show_badges
  const showFocus =
    (effectiveOwnerView || data.visibility.show_focus_hours) && data.totalFocusMinutes !== null
  const showActivity = effectiveOwnerView || data.visibility.show_activity

  const progress = levelProgress(data.xp)
  const effectiveIsAuth = previewAsVisitor ? false : isAuthenticated

  const motionProps = (delay = 0) =>
    reducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.28, delay, ease: [0.2, 0.8, 0.2, 1] as const },
        }

  return (
    <div className="space-y-4">
      <motion.div {...motionProps(0)}>
        <ProfileBannerHeader
          data={data}
          isOwnerMode={isOwnerMode}
          isAuthenticated={effectiveIsAuth}
          hasHandle={hasHandle}
          mySquadName={mySquadName}
          invited={invited}
          invitePending={invitePending}
          nudgePending={nudgePending}
          friendStatus={friendStatus}
          friendActionPending={friendActionPending}
          previewAsVisitor={previewAsVisitor}
          onTogglePreview={onTogglePreview}
          onCustomize={onCustomize ? () => onCustomize('identity') : undefined}
          onEditHandle={onEditHandle}
          onOpenShare={() => setShareOpen(true)}
          onInvite={onInvite}
          onNudge={onNudge}
          onAddFriend={onAddFriend}
          onAcceptFriend={onAcceptFriend}
          onDeclineFriend={onDeclineFriend}
          onCancelFriend={onCancelFriend}
          onRemoveFriend={onRemoveFriend}
          onRequireAuth={onRequireAuth}
          inviteError={inviteError}
        />
      </motion.div>

      <motion.div {...motionProps(0.04)}>
        <KudosBar
          counts={data.kudosCounts}
          viewerKudosToday={data.viewerKudosToday}
          isOwner={isOwnerMode}
          isAuthenticated={effectiveIsAuth}
          pending={kudosPending}
          onSend={onSendKudos}
          onRequireAuth={onRequireAuth}
        />
      </motion.div>

      {/* Macro-metrics strip */}
      <motion.div
        {...motionProps(0.08)}
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="bg-card shadow-e1 flex flex-col justify-between rounded-xl border p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs font-medium">Level &amp; XP</span>
            <Star aria-hidden className="text-xp size-4" />
          </div>
          <p className="font-display mt-1 text-2xl font-bold tabular-nums">
            Lvl {progress.level}
          </p>
          <XpBar
            compact
            level={progress.level}
            current={progress.current}
            needed={progress.needed}
            className="mt-2"
          />
        </div>

        <StatTile
          icon={Flame}
          label="Streak"
          value={`${data.streak}d`}
          hint={data.longestStreak > data.streak ? `Best: ${data.longestStreak}d` : 'Personal best'}
          tone="streak"
        />

        {showFocus ? (
          <StatTile
            icon={Clock}
            label="Focus time"
            value={formatFocusHours(data.totalFocusMinutes ?? 0)}
            hint={`${formatFocusHours(data.weekFocusMinutes ?? 0)} this week`}
            tone="primary"
          />
        ) : (
          <StatTile
            icon={Clock}
            label="Focus time"
            value="Private"
            hint="Hidden by member"
            tone="primary"
          />
        )}

        <StatTile
          icon={Sparkles}
          label="Kudos"
          value={data.kudosCounts.total}
          hint={data.inSquad ? `${data.squadMemberCount} in squad` : 'Open to squad'}
          tone="league"
        />
      </motion.div>

      {/* 12-column Bento grid */}
      <motion.div {...motionProps(0.12)} className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          {showHeatmap ? <ConsistencyHeatmap entries={data.heatmap} /> : null}
          {showBadges ? (
            <TrophyShowcase
              pinnedBadges={data.pinnedBadges}
              unlockedBadges={data.unlockedBadges}
              isOwner={effectiveOwnerView}
              onCustomize={onCustomize ? () => onCustomize('showcase') : undefined}
            />
          ) : null}
          {showActivity ? <ProfileMilestonesFeed milestones={data.recentMilestones} /> : null}
          {!showHeatmap && !showBadges && !showActivity ? (
            <div className="bg-card text-muted-foreground rounded-xl border border-dashed px-6 py-10 text-center text-sm">
              @{data.handle} keeps their activity sections private.
            </div>
          ) : null}
        </div>

        <div className="space-y-4 lg:col-span-4">
          {effectiveOwnerView ? friendsSection : null}

          <ProfileSquadCard
            inSquad={data.inSquad}
            squadName={data.squadName}
            squadMemberCount={data.squadMemberCount}
            squadMates={data.squadMates}
            isAuthenticated={effectiveIsAuth}
            isOwner={effectiveOwnerView}
            onRequireAuth={onRequireAuth}
          />

          <div className="bg-card/80 text-muted-foreground flex items-start gap-2.5 rounded-xl border p-4 text-xs leading-relaxed">
            <ShieldCheck aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
            <p>
              Handle and opt-in progress only. Real names, email addresses, private habit titles,
              and session notes are never shown on profiles.
            </p>
          </div>
        </div>
      </motion.div>

      <ShareProfileDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        handle={data.handle}
        level={data.level}
        streak={data.streak}
        squadName={data.squadName}
        bannerTheme={data.bannerTheme}
      />
    </div>
  )
}
