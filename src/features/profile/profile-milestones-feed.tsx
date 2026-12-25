import { formatDistanceToNow, parseISO } from 'date-fns'
import { Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { SectionCard } from '@/components/ui/section-card'
import { PROFILE_KUDOS_META } from '@/lib/profile-social'
import { BADGES } from '@/services/gamification-service'
import type { ProfileMilestone } from '@/services/squad-service'

const BADGE_BY_ID = new Map(BADGES.map((b) => [b.id, b]))

export interface ProfileMilestonesFeedProps {
  milestones: ProfileMilestone[]
  className?: string
}

/**
 * Strava/Duolingo-style vertical feed showing recent server-verified badge
 * unlocks and peer kudos reactions.
 */
export function ProfileMilestonesFeed({ milestones, className }: ProfileMilestonesFeedProps) {
  return (
    <SectionCard
      icon={Sparkles}
      title="Recent milestones"
      description="Unlocked badges and peer reactions"
      className={className}
    >
      {milestones.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No recent milestones yet. Earn a badge or receive kudos to light up this timeline.
        </p>
      ) : (
        <ul className="space-y-3">
          {milestones.map((item) => {
            const relTime = formatDistanceToNow(parseISO(item.at), { addSuffix: true })
            if (item.kind === 'badge') {
              const def = item.badgeId ? BADGE_BY_ID.get(item.badgeId) : null
              return (
                <li key={`badge-${item.id}`} className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="bg-xp/12 ring-xp/25 flex size-9 shrink-0 items-center justify-center rounded-full text-base ring-1"
                  >
                    {def?.emoji ?? '🏆'}
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-sm leading-snug">
                      Unlocked <span className="font-semibold">{def?.name ?? item.badgeId}</span>
                    </p>
                    <p className="text-muted-foreground text-xs">{relTime}</p>
                  </div>
                </li>
              )
            }

            const meta = item.kudosKind ? PROFILE_KUDOS_META[item.kudosKind] : PROFILE_KUDOS_META.clap
            return (
              <li key={`kudos-${item.id}`} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="bg-primary/10 ring-primary/20 flex size-9 shrink-0 items-center justify-center rounded-full text-base ring-1"
                >
                  {meta.emoji}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-sm leading-snug">
                    {item.senderHandle ? (
                      <Link
                        to={`/u/${encodeURIComponent(item.senderHandle)}`}
                        className="hover:text-primary font-semibold underline-offset-4 hover:underline"
                      >
                        @{item.senderHandle}
                      </Link>
                    ) : (
                      <span className="font-semibold">A student</span>
                    )}{' '}
                    <span className="text-muted-foreground">
                      sent {meta.shortLabel.toLowerCase()}
                    </span>
                  </p>
                  <p className="text-muted-foreground text-xs">{relTime}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}
