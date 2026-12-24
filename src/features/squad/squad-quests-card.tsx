import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Loader2,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ListSkeleton } from '@/components/ui/page-skeleton'
import { SectionCard } from '@/components/ui/section-card'
import { useClaimSquadQuest, useSquadQuests } from '@/features/squad/hooks'
import { formatSquadQuestValue, type SquadQuestMetric } from '@/lib/squad-quests'
import { cn } from '@/lib/utils'
import type { SquadQuestItem } from '@/services/squad-service'

const METRIC_META: Record<
  SquadQuestMetric,
  {
    icon: typeof Clock
    iconClass: string
    bgClass: string
    barClass: string
  }
> = {
  focus_minutes: {
    icon: Clock,
    iconClass: 'text-primary',
    bgClass: 'bg-primary/10',
    barClass: 'bg-primary',
  },
  active_days: {
    icon: Flame,
    iconClass: 'text-streak',
    bgClass: 'bg-streak/12',
    barClass: 'bg-streak',
  },
  weekly_xp: {
    icon: Zap,
    iconClass: 'text-xp',
    bgClass: 'bg-xp/12',
    barClass: 'bg-xp',
  },
}

function QuestRow({
  quest,
  claimingId,
  onClaim,
}: {
  quest: SquadQuestItem
  claimingId: string | null
  onClaim: (questId: string) => void
}) {
  const [expanded, setExpanded] = React.useState(false)
  const meta = METRIC_META[quest.metric]
  const Icon = meta.icon
  const completed = quest.progress >= quest.target
  const percent = quest.target > 0 ? Math.min(100, Math.round((quest.progress / quest.target) * 100)) : 0
  const canClaim = completed && !quest.claimed && quest.myContribution > 0
  const isClaiming = claimingId === quest.id
  const activeContributors = quest.contributors.filter((c) => c.amount > 0)
  const topContributors = activeContributors.slice(0, 3)

  return (
    <li
      className={cn(
        'rounded-xl border p-3.5 transition-colors sm:p-4',
        completed ? 'border-success/35 bg-success/[0.04]' : 'bg-muted/20',
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div
            aria-hidden
            className={cn(
              'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg',
              completed ? 'bg-success/15 text-success' : cn(meta.bgClass, meta.iconClass),
            )}
          >
            {completed ? <Check className="size-4.5" strokeWidth={2.5} /> : <Icon className="size-4.5" />}
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium leading-snug">{quest.title}</p>
              {quest.claimed ? (
                <Badge variant="success" className="text-[11px]">
                  <Check aria-hidden className="size-3" /> Claimed
                </Badge>
              ) : (
                <Badge variant="outline" className="border-xp/30 bg-xp/10 text-xp text-[11px] tabular-nums">
                  +{quest.reward} XP
                </Badge>
              )}
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">{quest.description}</p>
          </div>
        </div>

        {canClaim ? (
          <Button
            type="button"
            size="sm"
            variant="success"
            disabled={claimingId !== null}
            onClick={() => onClaim(quest.id)}
            className="w-full shrink-0 sm:w-auto"
          >
            {isClaiming ? <Loader2 className="animate-spin" /> : <Sparkles />}
            Claim +{quest.reward} XP
          </Button>
        ) : completed && !quest.claimed && quest.myContribution <= 0 ? (
          <span className="text-muted-foreground shrink-0 text-xs sm:text-right">
            Log activity to claim
          </span>
        ) : null}
      </div>

      {/* Progress bar + readout */}
      <div className="mt-3 space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <span className="font-medium tabular-nums">
            {formatSquadQuestValue(quest.metric, quest.progress)}{' '}
            <span className="text-muted-foreground font-normal">
              / {formatSquadQuestValue(quest.metric, quest.target)}
            </span>
          </span>
          <span className="text-muted-foreground tabular-nums">{percent}%</span>
        </div>
        <div
          role="progressbar"
          aria-label={quest.title}
          aria-valuemin={0}
          aria-valuemax={quest.target}
          aria-valuenow={Math.min(quest.progress, quest.target)}
          className="bg-muted h-2 w-full overflow-hidden rounded-full"
        >
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              completed ? 'bg-success' : meta.barClass,
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* Handle-only contributors strip + expandable full breakdown */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {topContributors.length === 0 ? (
            <span className="text-muted-foreground">No contributions logged yet this week</span>
          ) : (
            topContributors.map((c, idx) => (
              <React.Fragment key={c.handle}>
                {idx > 0 ? (
                  <span aria-hidden className="text-muted-foreground/50">
                    &middot;
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1">
                  {c.isMe ? (
                    <span className="text-foreground font-medium">You</span>
                  ) : (
                    <Link
                      to={`/u/${encodeURIComponent(c.handle)}`}
                      className="text-foreground hover:text-primary font-medium underline-offset-4 hover:underline"
                    >
                      @{c.handle}
                    </Link>
                  )}
                  <span className="text-muted-foreground tabular-nums">
                    {formatSquadQuestValue(quest.metric, c.amount)}
                  </span>
                </span>
              </React.Fragment>
            ))
          )}
        </div>

        {quest.contributors.length > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1 text-xs font-medium transition-colors"
          >
            {expanded ? 'Hide' : 'Breakdown'}
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
        ) : null}
      </div>

      {expanded ? (
        <ul className="border-border/70 mt-2.5 grid grid-cols-1 gap-1.5 border-t pt-2.5 sm:grid-cols-2">
          {quest.contributors.map((c) => {
            const share = quest.target > 0 ? Math.min(100, Math.round((c.amount / quest.target) * 100)) : 0
            return (
              <li
                key={c.handle}
                className="bg-background/60 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
              >
                <span className="min-w-0 truncate">
                  {c.isMe ? (
                    <span className="font-medium">You (@{c.handle})</span>
                  ) : (
                    <Link
                      to={`/u/${encodeURIComponent(c.handle)}`}
                      className="hover:text-primary font-medium underline-offset-4 hover:underline"
                    >
                      @{c.handle}
                    </Link>
                  )}
                </span>
                <span className="text-muted-foreground shrink-0 tabular-nums">
                  {formatSquadQuestValue(quest.metric, c.amount)} ({share}%)
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </li>
  )
}

export function SquadQuestsCard({
  inSquad,
  onQuestClaimed,
}: {
  inSquad: boolean
  onQuestClaimed?: () => void
}) {
  const questsQuery = useSquadQuests(inSquad)
  const claimMutation = useClaimSquadQuest()
  const [claimingId, setClaimingId] = React.useState<string | null>(null)

  const board = questsQuery.data

  function handleClaim(questId: string) {
    setClaimingId(questId)
    claimMutation.mutate(questId, {
      onSuccess: () => onQuestClaimed?.(),
      onSettled: () => setClaimingId(null),
    })
  }

  return (
    <SectionCard
      data-tour="squad-quests"
      icon={Target}
      title="Squad quests"
      description={
        board
          ? `Weekly co-op goals scaled for ${board.scaleCount} members · resets Monday.`
          : 'Weekly co-op goals for focus time, active days, and squad XP.'
      }
      action={
        board ? (
          <Badge variant={board.sweep.completedCount >= board.sweep.totalQuests ? 'success' : 'muted'}>
            {board.sweep.completedCount}/{board.sweep.totalQuests} done
          </Badge>
        ) : null
      }
    >
      {questsQuery.isLoading ? (
        <ListSkeleton rows={3} />
      ) : questsQuery.isError || !board ? (
        <p className="text-muted-foreground text-sm">
          Squad quests could not be loaded right now. They will be back shortly.
        </p>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-2.5">
            {board.quests.map((quest) => (
              <QuestRow
                key={quest.id}
                quest={quest}
                claimingId={claimingId}
                onClaim={handleClaim}
              />
            ))}
          </ul>

          {/* 3/3 Weekly Sweep bonus bar */}
          <div
            className={cn(
              'flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between',
              board.sweep.completedCount >= board.sweep.totalQuests
                ? 'border-xp/40 bg-xp/[0.06]'
                : 'border-dashed bg-muted/15',
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <div
                aria-hidden
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-lg',
                  board.sweep.completedCount >= board.sweep.totalQuests
                    ? 'bg-xp/15 text-xp'
                    : 'bg-muted text-muted-foreground',
                )}
              >
                <Sparkles className="size-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  3/3 Weekly sweep{' '}
                  <span className="text-xp font-semibold tabular-nums">+{board.sweep.reward} XP</span>
                </p>
                <p className="text-muted-foreground text-xs">
                  {board.sweep.claimed
                    ? 'Sweep bonus claimed for this week — nice teamwork!'
                    : board.sweep.completedCount >= board.sweep.totalQuests
                      ? board.sweep.hasContributed
                        ? 'All 3 squad quests finished! Claim your team sweep bonus.'
                        : 'All 3 finished — log at least one activity this week to claim.'
                      : `Complete all ${board.sweep.totalQuests} squad quests together before Monday.`}
                </p>
              </div>
            </div>

            {board.sweep.claimed ? (
              <Badge variant="success" className="w-fit shrink-0">
                <Check aria-hidden className="size-3" /> Claimed
              </Badge>
            ) : board.sweep.canClaim ? (
              <Button
                type="button"
                size="sm"
                disabled={claimingId !== null}
                onClick={() => handleClaim(board.sweep.id)}
                className="w-full shrink-0 sm:w-auto"
              >
                {claimingId === board.sweep.id ? <Loader2 className="animate-spin" /> : <Sparkles />}
                Claim +{board.sweep.reward} XP
              </Button>
            ) : (
              <div
                aria-hidden
                className="flex shrink-0 items-center gap-1.5"
              >
                {Array.from({ length: board.sweep.totalQuests }).map((_, idx) => (
                  <span
                    key={idx}
                    className={cn(
                      'size-2.5 rounded-full transition-colors',
                      idx < board.sweep.completedCount ? 'bg-success' : 'bg-muted-foreground/25',
                    )}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </SectionCard>
  )
}
