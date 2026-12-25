import { ArrowRight, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ListSkeleton } from '@/components/ui/page-skeleton'
import { SectionCard } from '@/components/ui/section-card'
import { useMySquad, useSquadBoard } from '@/features/squad/hooks'
import { ordinal, rankStandings, SQUAD_MAX, SQUAD_MIN } from '@/lib/squads'
import { cn } from '@/lib/utils'

export interface SquadCardProps {
  className?: string
}

/** Squad summary on the dashboard (no background polling while on Dashboard). */
export function SquadCard({ className }: SquadCardProps) {
  const squad = useMySquad()
  const board = useSquadBoard(Boolean(squad.data), { poll: false })
  const ranked = rankStandings(board.data ?? [])
  const me = ranked.find(({ row }) => row.isMe)
  const focusingCount = (board.data ?? []).filter((member) => !member.isMe && member.isFocusing).length
  const shown = ranked.filter((_, index) => index < 3 || ranked[index]?.row.isMe)

  const description = squad.isLoading
    ? undefined
    : !squad.data
      ? 'Not in one yet'
      : squad.data.memberCount < SQUAD_MIN
        ? `Forming: ${squad.data.memberCount} of ${SQUAD_MIN} to start`
        : me
          ? `You're ${ordinal(me.rank)} of ${ranked.length}${focusingCount > 0 ? ` · ${focusingCount} focusing live` : ''}`
          : undefined

  return (
    <SectionCard
      data-tour="squad"
      className={className}
      icon={Users}
      title={squad.data ? squad.data.name : 'Squad'}
      description={description}
      action={
        <Button asChild variant="ghost" size="sm">
          <Link to="/app/squad">
            {squad.data ? 'Open' : 'Start one'} <ArrowRight />
          </Link>
        </Button>
      }
    >
      {squad.isLoading || (squad.data && board.isLoading) ? (
        <ListSkeleton rows={3} />
      ) : !squad.data ? (
        <p className="text-muted-foreground text-sm">
          Stay consistent with {SQUAD_MIN - 1} to {SQUAD_MAX - 1} friends: weekly XP, streaks, live
          co-focus status, and quick nudges — handle-only.
        </p>
      ) : (
        <ol className="space-y-1">
          {shown.map(({ row, rank }) => (
            <li
              key={row.handle}
              className={cn('flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm', row.isMe && 'bg-league/8')}
            >
              <span className="text-muted-foreground w-5 shrink-0 text-right font-semibold tabular-nums">{rank}</span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium">
                {row.isFocusing ? (
                  <>
                    <span aria-hidden className="bg-success size-2 shrink-0 animate-pulse rounded-full" />
                    <span className="sr-only">Focusing now: </span>
                  </>
                ) : null}
                <span className="truncate">
                  {row.handle}
                  {row.isMe ? <span className="text-muted-foreground font-normal"> (you)</span> : null}
                </span>
              </span>
              <span className="text-xp shrink-0 font-semibold tabular-nums">{row.weeklyXp.toLocaleString()} XP</span>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  )
}
