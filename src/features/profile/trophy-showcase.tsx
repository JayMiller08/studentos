import { format, parseISO } from 'date-fns'
import { Award, Pin, Trophy } from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SectionCard } from '@/components/ui/section-card'
import { BADGES } from '@/services/gamification-service'
import type { PublicProfileBadge } from '@/services/squad-service'
import { cn } from '@/lib/utils'

const BADGE_BY_ID = new Map(BADGES.map((b) => [b.id, b]))

export interface TrophyShowcaseProps {
  pinnedBadges: string[]
  unlockedBadges: PublicProfileBadge[]
  isOwner?: boolean
  onCustomize?: () => void
  className?: string
}

/**
 * GitHub-pinned showcase + Duolingo trophy shelf. Highlights up to 3 curated
 * badges as elevated cards, with the rest displayed in a compact collection.
 */
export function TrophyShowcase({
  pinnedBadges,
  unlockedBadges,
  isOwner = false,
  onCustomize,
  className,
}: TrophyShowcaseProps) {
  const unlockedMap = React.useMemo(
    () => new Map(unlockedBadges.map((b) => [b.badgeId, b.unlockedAt])),
    [unlockedBadges],
  )

  const featuredIds = React.useMemo(() => {
    const validPinned = pinnedBadges.filter((id) => unlockedMap.has(id) && BADGE_BY_ID.has(id))
    if (validPinned.length > 0) return validPinned.slice(0, 3)
    return unlockedBadges
      .map((b) => b.badgeId)
      .filter((id) => BADGE_BY_ID.has(id))
      .slice(0, 3)
  }, [pinnedBadges, unlockedBadges, unlockedMap])

  const featuredSet = new Set(featuredIds)
  const restBadges = unlockedBadges
    .map((b) => ({ id: b.badgeId, unlockedAt: b.unlockedAt, def: BADGE_BY_ID.get(b.badgeId) }))
    .filter((item): item is { id: string; unlockedAt: string; def: NonNullable<typeof item.def> } =>
      Boolean(item.def) && !featuredSet.has(item.id),
    )

  const secretCount = unlockedBadges.filter((b) => BADGE_BY_ID.get(b.badgeId)?.hidden).length

  return (
    <SectionCard
      data-tour="profile-trophies"
      icon={Trophy}
      title="Trophy showcase"
      description={
        secretCount > 0
          ? `${unlockedBadges.length} of ${BADGES.length} unlocked · ${secretCount} hidden discovered`
          : `${unlockedBadges.length} of ${BADGES.length} unlocked`
      }
      action={
        isOwner ? (
          <Button asChild variant="ghost" size="sm">
            <Link to="/app/achievements">View all</Link>
          </Button>
        ) : undefined
      }
      className={className}
    >
      {unlockedBadges.length === 0 ? (
        <div className="bg-muted/40 flex flex-col items-center gap-2 rounded-xl border border-dashed py-8 text-center">
          <Award aria-hidden className="text-muted-foreground size-7" />
          <p className="text-sm font-medium">No badges unlocked yet</p>
          <p className="text-muted-foreground max-w-xs text-xs">
            Complete a Pomodoro, build a streak, or log habits to earn your first trophy.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {featuredIds.map((id) => {
              const def = BADGE_BY_ID.get(id)!
              const unlockedAt = unlockedMap.get(id)
              const isPinned = pinnedBadges.includes(id)
              return (
                <div
                  key={id}
                  className={cn(
                    'shadow-e1 hover:shadow-e2 relative flex flex-col items-center gap-1.5 rounded-xl border p-4 text-center transition-all duration-200 hover:-translate-y-0.5',
                    def.hidden ? 'border-quest/35 bg-quest/8' : 'border-xp/30 bg-xp/6',
                  )}
                >
                  {isPinned ? (
                    <span
                      role="img"
                      aria-label="Pinned badge"
                      className={cn(
                        'absolute top-2.5 right-2.5',
                        def.hidden ? 'text-quest' : 'text-xp',
                      )}
                    >
                      <Pin aria-hidden className="size-3.5" />
                    </span>
                  ) : null}
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-12 items-center justify-center rounded-full text-2xl ring-1',
                      def.hidden ? 'bg-quest/15 ring-quest/25' : 'bg-xp/12 ring-xp/25',
                    )}
                  >
                    {def.emoji}
                  </span>
                  <p className="font-display text-sm font-semibold">{def.name}</p>
                  <p className="text-muted-foreground line-clamp-2 text-xs">{def.description}</p>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
                    {def.hidden ? (
                      <Badge variant="muted" className="border-quest/30 text-quest text-[10px]">
                        Secret
                      </Badge>
                    ) : null}
                    {unlockedAt ? (
                      <Badge variant="muted" className="text-[11px]">
                        {format(parseISO(unlockedAt), 'd MMM yyyy')}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>

          {restBadges.length > 0 ? (
            <div className="flex flex-wrap gap-2 border-t pt-3">
              {restBadges.map(({ id, def }) => (
                <div
                  key={id}
                  className="bg-muted/60 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                >
                  <span aria-hidden>{def.emoji}</span>
                  <span>{def.name}</span>
                </div>
              ))}
            </div>
          ) : null}

          {isOwner && onCustomize ? (
            <div className="flex justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={onCustomize}>
                <Pin className="size-3.5" /> Choose pinned badges
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </SectionCard>
  )
}
