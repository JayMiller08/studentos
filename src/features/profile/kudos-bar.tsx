import * as React from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { RewardBurst } from '@/components/ui/reward-burst'
import { PROFILE_KUDOS_META, PROFILE_KUDOS_ORDER } from '@/lib/profile-social'
import { cn } from '@/lib/utils'
import type { ProfileKudosCounts } from '@/services/squad-service'
import type { ProfileKudosKind } from '@/types/models'

export interface KudosBarProps {
  counts: ProfileKudosCounts
  viewerKudosToday: ProfileKudosKind | null
  isOwner: boolean
  isAuthenticated: boolean
  pending?: boolean
  onSend?: (kind: ProfileKudosKind) => void
  onRequireAuth?: () => void
  className?: string
}

/**
 * Duolingo-inspired one-tap reaction bar with live counts and RewardBurst sparks.
 * Strictly template-based (zero free-text, zero XP).
 */
export function KudosBar({
  counts,
  viewerKudosToday,
  isOwner,
  isAuthenticated,
  pending = false,
  onSend,
  onRequireAuth,
  className,
}: KudosBarProps) {
  const [burstKind, setBurstKind] = React.useState<ProfileKudosKind | null>(null)
  const burstTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current)
    }
  }, [])

  function trigger(kind: ProfileKudosKind) {
    if (isOwner || pending || viewerKudosToday || !onSend) return
    setBurstKind(kind)
    if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current)
    burstTimerRef.current = window.setTimeout(() => setBurstKind(null), 750)
    onSend(kind)
  }

  return (
    <div
      data-tour="profile-kudos"
      className={cn(
        'bg-card shadow-e1 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {PROFILE_KUDOS_ORDER.map((kind) => {
          const meta = PROFILE_KUDOS_META[kind]
          const count = counts[kind] ?? 0
          const sentThis = viewerKudosToday === kind
          const interactive = isAuthenticated && !isOwner && !viewerKudosToday && Boolean(onSend)

          if (!isAuthenticated) {
            return (
              <Button
                key={kind}
                type="button"
                variant="outline"
                size="sm"
                asChild
                className="relative h-8 rounded-full px-3 text-xs font-medium"
                onClick={onRequireAuth}
              >
                <Link to="/auth/login" aria-label={`Sign in to ${meta.label.toLowerCase()}`}>
                  <span aria-hidden>{meta.emoji}</span>
                  <span>{meta.shortLabel}</span>
                  <span className="text-muted-foreground tabular-nums">{count}</span>
                </Link>
              </Button>
            )
          }

          return (
            <div key={kind} className="relative">
              <RewardBurst active={burstKind === kind} tone={kind === 'fire' ? 'streak' : kind === 'bolt' ? 'xp' : 'league'} />
              <Button
                type="button"
                variant={sentThis ? 'default' : 'outline'}
                size="sm"
                disabled={isOwner || pending || Boolean(viewerKudosToday)}
                onClick={() => trigger(kind)}
                aria-pressed={sentThis}
                aria-label={
                  isOwner
                    ? `${meta.shortLabel}: ${count} received`
                    : sentThis
                      ? `Sent ${meta.shortLabel.toLowerCase()} today`
                      : `${meta.label} (${count})`
                }
                className={cn(
                  'h-8 rounded-full px-3 text-xs font-medium transition-transform',
                  interactive && 'hover:-translate-y-0.5 active:scale-95',
                  isOwner && 'disabled:opacity-90',
                )}
              >
                <span aria-hidden>{meta.emoji}</span>
                <span>{meta.shortLabel}</span>
                <span
                  className={cn(
                    'tabular-nums',
                    sentThis ? 'text-primary-foreground/90' : 'text-muted-foreground',
                  )}
                >
                  {count}
                </span>
              </Button>
            </div>
          )
        })}
      </div>

      <p className="text-muted-foreground text-xs">
        {isOwner
          ? `${counts.total} reaction${counts.total === 1 ? '' : 's'} received`
          : viewerKudosToday
            ? `You sent ${PROFILE_KUDOS_META[viewerKudosToday].emoji} today`
            : isAuthenticated
              ? 'Tap to hype them up (1 per day)'
              : 'Sign in to send kudos'}
      </p>
    </div>
  )
}
