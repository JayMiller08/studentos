import { format, parseISO } from 'date-fns'
import {
  Calendar,
  Check,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  Pencil,
  Send,
  Share2,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ProgressRing } from '@/components/ui/progress-ring'
import { ProfileAvatar } from '@/features/profile/profile-avatar'
import { GOAL_OPTIONS } from '@/lib/goals'
import { getBannerTheme, streakTier } from '@/lib/profile-social'
import { SQUAD_NUDGE_META, type SquadNudgeKind } from '@/lib/squads'
import { cn } from '@/lib/utils'
import { levelProgress } from '@/services/gamification-service'
import type { FriendStatusKind } from '@/services/friends-service'
import type { PublicProfilePreview } from '@/services/squad-service'

const GOAL_MAP = new Map(GOAL_OPTIONS.map((g) => [g.id, g]))
const NUDGE_ORDER: SquadNudgeKind[] = ['cheer', 'focus_invite', 'streak_nudge']

export interface ProfileBannerHeaderProps {
  data: PublicProfilePreview
  isOwnerMode: boolean
  isAuthenticated: boolean
  hasHandle?: boolean
  mySquadName?: string | null
  invited?: boolean
  invitePending?: boolean
  nudgePending?: boolean
  friendStatus?: FriendStatusKind
  friendActionPending?: boolean
  previewAsVisitor?: boolean
  onTogglePreview?: () => void
  onCustomize?: () => void
  onEditHandle?: () => void
  onOpenShare?: () => void
  onInvite?: () => void
  onNudge?: (kind: SquadNudgeKind) => void
  onAddFriend?: () => void
  onAcceptFriend?: () => void
  onDeclineFriend?: () => void
  onCancelFriend?: () => void
  onRemoveFriend?: () => void
  onRequireAuth?: () => void
  inviteError?: string | null
}

export function ProfileBannerHeader({
  data,
  isOwnerMode,
  isAuthenticated,
  hasHandle = true,
  mySquadName,
  invited = false,
  invitePending = false,
  nudgePending = false,
  friendStatus = 'none',
  friendActionPending = false,
  previewAsVisitor = false,
  onTogglePreview,
  onCustomize,
  onEditHandle,
  onOpenShare,
  onInvite,
  onNudge,
  onAddFriend,
  onAcceptFriend,
  onDeclineFriend,
  onCancelFriend,
  onRemoveFriend,
  onRequireAuth,
  inviteError,
}: ProfileBannerHeaderProps) {
  const theme = getBannerTheme(data.bannerTheme)
  const progress = levelProgress(data.xp)
  const tier = streakTier(data.streak)
  const joinedLabel = (() => {
    try {
      return `Joined ${format(parseISO(data.joinedAt), 'MMM yyyy')}`
    } catch {
      return null
    }
  })()

  const goalChips = data.goals
    .map((id) => GOAL_MAP.get(id as (typeof GOAL_OPTIONS)[number]['id']))
    .filter((g): g is (typeof GOAL_OPTIONS)[number] => Boolean(g))

  return (
    <section
      data-tour="profile-hero"
      className="bg-card shadow-e2 overflow-hidden rounded-2xl border"
    >
      {/* Full-bleed customizable banner */}
      <div
        className="relative h-36 w-full overflow-hidden sm:h-44"
        style={{ background: theme.cssBackground }}
      >
        {/* Subtle dot texture so banners match StudentOS's console finish */}
        <div
          aria-hidden
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage: 'radial-gradient(oklch(1 0 0 / 0.45) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/35 to-transparent"
        />

        {/* Top-right floating quick tags */}
        <div className="absolute top-3 right-3 flex flex-wrap items-center justify-end gap-2">
          {data.isFocusing ? (
            <span className="bg-background/90 text-foreground border-success/40 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold shadow-sm backdrop-blur-md">
              <span aria-hidden className="bg-success size-2 rounded-full" />
              Focusing &middot; {data.focusMode === 'deep_work' ? 'Deep work' : 'Pomodoro'}
            </span>
          ) : null}
          {tier ? (
            <span className="bg-background/90 text-foreground inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold shadow-sm backdrop-blur-md">
              <Flame
                aria-hidden
                className={cn('size-3.5', tier.tone === 'xp' ? 'text-xp' : 'text-streak')}
              />
              {tier.label}
            </span>
          ) : null}
        </div>
      </div>

      {/* Avatar + Actions row */}
      <div className="px-5 pb-5 sm:px-6 sm:pb-6">
        <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-end gap-3.5">
            <ProfileAvatar
              handle={data.handle}
              avatarUrl={data.avatarUrl}
              avatarPreset={data.avatarPreset}
              size="xl"
              isFocusing={data.isFocusing}
              streak={data.streak}
            />
            <ProgressRing
              value={progress.percent / 100}
              size={52}
              thickness={5}
              arcClassName="stroke-xp"
              trackClassName="stroke-xp/20"
              className="bg-card shadow-e1 mb-1 size-13 shrink-0 rounded-full border"
            >
              <span className="font-display text-sm leading-none font-bold tabular-nums">
                {progress.level}
              </span>
              <span className="text-muted-foreground text-[9px] leading-none font-semibold uppercase">
                lvl
              </span>
            </ProgressRing>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:pb-1">
            {isOwnerMode ? (
              <>
                {onCustomize ? (
                  <Button type="button" size="sm" onClick={onCustomize}>
                    <Pencil /> Customize
                  </Button>
                ) : null}
                {onTogglePreview ? (
                  <Button
                    type="button"
                    variant={previewAsVisitor ? 'default' : 'outline'}
                    size="sm"
                    onClick={onTogglePreview}
                    aria-pressed={previewAsVisitor}
                  >
                    {previewAsVisitor ? <EyeOff /> : <Eye />}
                    {previewAsVisitor ? 'Exit preview' : 'Preview'}
                  </Button>
                ) : null}
                {onOpenShare ? (
                  <Button type="button" variant="outline" size="sm" onClick={onOpenShare}>
                    <Share2 /> Share &amp; QR
                  </Button>
                ) : null}
              </>
            ) : isAuthenticated ? (
              <>
                {data.isSquadmate && onNudge ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" size="sm" disabled={nudgePending}>
                        {nudgePending ? <Loader2 className="animate-spin" /> : <Send />}
                        Nudge
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {NUDGE_ORDER.map((kind) => (
                        <DropdownMenuItem key={kind} onSelect={() => onNudge(kind)}>
                          <span aria-hidden>{SQUAD_NUDGE_META[kind].emoji}</span>
                          {SQUAD_NUDGE_META[kind].label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : !data.inSquad && mySquadName && onInvite ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={invitePending || invited}
                    onClick={onInvite}
                  >
                    {invitePending ? <Loader2 className="animate-spin" /> : <UserPlus />}
                    {invited ? 'Invited' : `Invite to ${mySquadName}`}
                  </Button>
                ) : null}
                {friendStatus === 'incoming' && onAcceptFriend && onDeclineFriend ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={friendActionPending}
                      onClick={onAcceptFriend}
                    >
                      {friendActionPending ? <Loader2 className="animate-spin" /> : <Check />}
                      Accept friend
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={friendActionPending}
                      onClick={onDeclineFriend}
                    >
                      <X /> Decline
                    </Button>
                  </>
                ) : friendStatus === 'friend' ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="secondary" size="sm" disabled={friendActionPending}>
                        <UserCheck /> Friends
                      </Button>
                    </DropdownMenuTrigger>
                    {onRemoveFriend ? (
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem variant="destructive" onSelect={onRemoveFriend}>
                          <UserMinus /> Remove friend
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    ) : null}
                  </DropdownMenu>
                ) : friendStatus === 'outgoing' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={friendActionPending || !onCancelFriend}
                    onClick={onCancelFriend}
                  >
                    <Clock /> Request sent
                  </Button>
                ) : onAddFriend ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={friendActionPending}
                    onClick={onAddFriend}
                  >
                    {friendActionPending ? <Loader2 className="animate-spin" /> : <UserPlus />}
                    Add friend
                  </Button>
                ) : null}
                {onOpenShare ? (
                  <Button type="button" variant="outline" size="sm" onClick={onOpenShare}>
                    <Share2 /> Share
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <Button asChild size="sm" onClick={onRequireAuth}>
                  <Link to="/auth/login">Sign in to connect</Link>
                </Button>
                {onOpenShare ? (
                  <Button type="button" variant="outline" size="sm" onClick={onOpenShare}>
                    <Share2 /> Share
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </div>

        {/* Handle, meta, status bubble, bio, goals */}
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight break-all sm:text-3xl">
              @{data.handle}
            </h1>
            {isOwnerMode && !previewAsVisitor && onEditHandle ? (
              <Button
                type="button"
                variant={hasHandle ? 'ghost' : 'outline'}
                size="sm"
                onClick={onEditHandle}
                aria-label={hasHandle ? 'Edit username' : 'Set up username'}
                className={cn(
                  'h-7 px-2.5 text-xs',
                  hasHandle ? 'text-muted-foreground hover:text-foreground' : null,
                )}
              >
                <Pencil aria-hidden className="size-3.5" />
                {hasHandle ? 'Edit' : 'Set up username'}
              </Button>
            ) : null}
            {joinedLabel ? (
              <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                <Calendar aria-hidden className="size-3.5" />
                {joinedLabel}
              </span>
            ) : null}
          </div>

          {data.statusText || data.statusEmoji ? (
            <div className="bg-muted/70 border-border inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium">
              {data.statusEmoji ? <span aria-hidden>{data.statusEmoji}</span> : null}
              {data.statusText ? <span className="truncate">{data.statusText}</span> : null}
            </div>
          ) : null}

          {data.bio ? (
            <p className="text-foreground/90 max-w-2xl text-sm leading-relaxed whitespace-pre-wrap">
              {data.bio}
            </p>
          ) : isOwnerMode ? (
            <p className="text-muted-foreground text-sm italic">
              Add a short bio and live status to bring your profile to life.
            </p>
          ) : null}

          {goalChips.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {goalChips.map((goal) => (
                <Badge key={goal.id} variant="muted" className="font-normal">
                  <span aria-hidden>{goal.emoji}</span> {goal.label}
                </Badge>
              ))}
            </div>
          ) : null}

          {inviteError ? (
            <p role="alert" className="text-destructive text-sm">
              {inviteError}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}
