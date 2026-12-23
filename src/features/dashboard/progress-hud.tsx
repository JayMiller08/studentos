import {
  Flame,
  type LucideIcon,
  Snowflake,
  Sparkles,
  Timer,
  Trophy,
} from 'lucide-react'
import type * as React from 'react'
import { Link } from 'react-router-dom'
import { AnimatedNumber } from '@/components/ui/animated-number'
import { Skeleton } from '@/components/ui/skeleton'
import { XpBar } from '@/components/ui/xp-bar'
import type { BadgeProgress } from '@/features/dashboard/progress'
import { cn, formatMinutes } from '@/lib/utils'
import { levelProgress } from '@/services/gamification-service'

const TILE = {
  xp: 'bg-xp/12 text-xp',
  primary: 'bg-primary/12 text-primary',
  streak: 'bg-streak/12 text-streak',
  league: 'bg-league/12 text-league',
} as const

interface CellProps {
  to: string
  label: string
  icon: LucideIcon
  tone: keyof typeof TILE
  summary: string
  children: React.ReactNode
}

function Cell({ to, label, icon: Icon, tone, summary, children }: CellProps) {
  return (
    <Link
      to={to}
      aria-label={summary}
      className="bg-card hover:bg-surface-2 focus-visible:ring-ring/60 flex min-w-0 flex-col gap-2 p-4 transition-colors duration-150 focus-visible:z-10 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:p-5"
    >
      <span className="text-muted-foreground flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] uppercase">
        <Icon aria-hidden className={cn('size-7 shrink-0 rounded-lg p-1.5', TILE[tone])} />
        {label}
      </span>
      {children}
    </Link>
  )
}

function Value({ children, unit }: { children: React.ReactNode; unit?: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className="font-display text-3xl leading-none font-semibold tracking-tight tabular-nums">
        {children}
      </span>
      {unit ? <span className="text-muted-foreground truncate text-xs">{unit}</span> : null}
    </span>
  )
}

function Detail({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 truncate text-xs tabular-nums">
      {children}
    </span>
  )
}

export interface ProgressHudProps {
  xp: number
  streak: { days: number; best: number; freezes: number; protectedToday: boolean }
  focus: { todayMinutes: number; weekMinutes: number } | null
  badges: BadgeProgress | null
}

/**
 * Four-cell progress HUD across the top of the dashboard:
 * Level/XP, Today's Focus, Streak + Freezes, Badges.
 */
export function ProgressHud({ xp, streak, focus, badges }: ProgressHudProps) {
  const level = levelProgress(xp)
  const toNext = Math.max(0, level.needed - level.current)

  return (
    <section aria-labelledby="progress-heading" data-tour="progress">
      <h2 id="progress-heading" className="sr-only">
        Your progress
      </h2>
      <div className="bg-border shadow-e1 grid grid-cols-2 gap-px overflow-hidden rounded-xl border lg:grid-cols-4">
        <Cell
          to="/app/achievements"
          label="Level"
          icon={Sparkles}
          tone="xp"
          summary={`Level ${level.level}, ${toNext.toLocaleString()} XP to level ${level.level + 1}, ${xp.toLocaleString()} XP in total. View achievements`}
        >
          <Value unit={<><AnimatedNumber value={xp} /> XP</>}>{level.level}</Value>
          <XpBar compact level={level.level} current={level.current} needed={level.needed} />
          <Detail>{toNext.toLocaleString()} XP to level {level.level + 1}</Detail>
        </Cell>

        <Cell
          to="/app/focus"
          label="Focus today"
          icon={Timer}
          tone="primary"
          summary={
            focus === null
              ? 'Focus today, loading. Open focus center'
              : `${formatMinutes(focus.todayMinutes)} focused today, ${formatMinutes(focus.weekMinutes)} this week. Open focus center`
          }
        >
          {focus === null ? (
            <>
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-3 w-28" />
            </>
          ) : (
            <>
              <Value>{formatMinutes(focus.todayMinutes)}</Value>
              <Detail>
                {focus.weekMinutes > 0
                  ? `${formatMinutes(focus.weekMinutes)} this week`
                  : 'Start a session to build momentum'}
              </Detail>
            </>
          )}
        </Cell>

        <Cell
          to="/app/achievements"
          label="Streak"
          icon={Flame}
          tone="streak"
          summary={`${streak.days}-day streak, best ${streak.best} days, ${streak.freezes} ${streak.freezes === 1 ? 'freeze' : 'freezes'} held${streak.protectedToday ? ', a freeze is covering yesterday' : ''}. View achievements`}
        >
          <Value unit={streak.days === 1 ? 'day' : 'days'}>{streak.days}</Value>
          <Detail>
            {streak.protectedToday ? (
              <>
                <Snowflake aria-hidden className="text-league size-3.5 shrink-0" />
                Freeze holding &mdash; focus or check a habit
              </>
            ) : streak.days === 0 ? (
              'Focus or complete a habit today'
            ) : (
              <>
                Best {streak.best}
                {streak.freezes > 0 ? (
                  <>
                    <span aria-hidden>&middot;</span>
                    <Snowflake aria-hidden className="text-league size-3.5 shrink-0" />
                    {streak.freezes}
                  </>
                ) : null}
              </>
            )}
          </Detail>
        </Cell>

        <Cell
          to="/app/achievements"
          label="Badges"
          icon={Trophy}
          tone="league"
          summary={
            badges === null
              ? 'Badges, loading. View achievements'
              : `${badges.unlocked} of ${badges.total} badges${badges.latest[0] ? `, latest ${badges.latest[0].name}` : ''}. View achievements`
          }
        >
          {badges === null ? (
            <>
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-3 w-24" />
            </>
          ) : (
            <>
              <span className="flex items-center gap-2">
                <Value unit={`of ${badges.total}`}>{badges.unlocked}</Value>
                {badges.latest.length > 0 ? (
                  <span aria-hidden className="flex -space-x-1 text-base leading-none">
                    {badges.latest.map((badge) => (
                      <span key={badge.id}>{badge.emoji}</span>
                    ))}
                  </span>
                ) : null}
              </span>
              <Detail>
                {badges.latest[0]
                  ? `Latest: ${badges.latest[0].name}`
                  : 'Start a focus session or habit to unlock your first badge'}
              </Detail>
            </>
          )}
        </Cell>
      </div>
    </section>
  )
}
