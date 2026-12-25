import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, Flame, Play, Plus, Repeat, Timer, Trophy } from 'lucide-react'
import * as React from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/app/providers/auth-provider'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { HeroCard } from '@/components/ui/hero-card'
import { ListSkeleton } from '@/components/ui/page-skeleton'
import { SectionCard } from '@/components/ui/section-card'
import { badgeProgress } from '@/features/dashboard/progress'
import { ProgressHud } from '@/features/dashboard/progress-hud'
import { useStudySessions } from '@/features/focus/hooks'
import { useAchievements } from '@/features/gamification/hooks'
import { useMySquad, useSquadBoard } from '@/features/squad/hooks'
import { SquadCard } from '@/features/squad/squad-card'
import { useAwardXp } from '@/hooks/use-award-xp'
import { useRealtimeTable } from '@/hooks/use-realtime'
import { queryKeys } from '@/lib/query-keys'
import { effectiveStreak, heldFreezes, isStreakProtected } from '@/lib/streak'
import { cn, formatMinutes, todayKey } from '@/lib/utils'
import { computeFocusStats } from '@/services/focus-service'
import { completedThisPeriod, habitsService } from '@/services/habits-service'
import type { Habit } from '@/types/models'

function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function readActiveTimerBanner(userId: string): { label: string; kind: 'pomodoro' | 'deep' } | null {
  try {
    const deepRaw = localStorage.getItem(`studentos.focus.${userId}.deepwork`)
    if (deepRaw) {
      const parsed = JSON.parse(deepRaw) as { startedAt?: number }
      if (parsed.startedAt && Date.now() - parsed.startedAt < 12 * 60 * 60 * 1000) {
        return { label: 'Deep work timer is running', kind: 'deep' }
      }
    }
    const pomoRaw = localStorage.getItem(`studentos.focus.${userId}.state`)
    if (pomoRaw) {
      const parsed = JSON.parse(pomoRaw) as { status?: string; phase?: string }
      if (parsed.status === 'running') {
        const phaseLabel =
          parsed.phase === 'focus' ? 'Pomodoro focus' : parsed.phase === 'long_break' ? 'Long break' : 'Short break'
        return { label: `${phaseLabel} timer is running`, kind: 'pomodoro' }
      }
    }
  } catch {
    // Ignore blocked or unreadable storage.
  }
  return null
}

function TodayHabitsCard() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const awardXp = useAwardXp()
  const today = todayKey()
  const userId = user?.id

  useRealtimeTable('habits', userId, userId ? queryKeys.habits(userId) : [])
  useRealtimeTable('habit_logs', userId, userId ? queryKeys.allHabitLogs(userId) : [])

  const habitsQuery = useQuery({
    queryKey: queryKeys.habits(userId ?? ''),
    queryFn: () => habitsService.list(userId!),
    enabled: Boolean(userId),
  })
  const logsQuery = useQuery({
    queryKey: queryKeys.habitLogs(userId ?? '', today, today),
    queryFn: () => habitsService.listLogs(userId!, today, today),
    enabled: Boolean(userId),
  })

  const checkHabit = useMutation({
    mutationFn: (habit: Habit) => habitsService.incrementLog(userId!, habit.id, today, habit.target_count),
    onSuccess: (result, habit) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.allHabitLogs(userId!) })
      if (result.completedNow) {
        void awardXp('habit_completed', `${habit.id}:${today}`)
      }
    },
  })

  const habits = habitsQuery.data ?? []
  const logs = logsQuery.data ?? []
  const isLoading = habitsQuery.isLoading || logsQuery.isLoading

  return (
    <SectionCard
      data-tour="dashboard-habits"
      icon={Repeat}
      title="Today's habits"
      description={
        habits.length > 0
          ? 'Check off your habits to earn XP and keep your streak alive'
          : 'Small daily reps build lasting streaks'
      }
      action={
        <Button asChild variant="ghost" size="sm">
          <Link to="/app/habits">
            Manage <ArrowRight />
          </Link>
        </Button>
      }
    >
      {isLoading ? (
        <ListSkeleton rows={3} />
      ) : habits.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-5">
          <p className="text-muted-foreground text-sm">
            You haven&apos;t added any habits yet. Start with one small daily habit.
          </p>
          <Button asChild size="sm">
            <Link to="/app/habits">
              <Plus /> Create a habit
            </Link>
          </Button>
        </div>
      ) : (
        <ul className="space-y-1.5">
          {habits.slice(0, 6).map((habit) => {
            const todayEntry = logs.find((l) => l.habit_id === habit.id && l.log_date === today)
            const count = todayEntry?.count ?? 0
            const done = habit.cadence === 'daily' ? count >= habit.target_count : completedThisPeriod(habit, logs).done
            const isMulti = habit.target_count > 1 && habit.cadence === 'daily'
            return (
              <li
                key={habit.id}
                className={cn(
                  'flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors',
                  done && 'bg-success/6 border-success/30',
                )}
              >
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg text-base"
                  style={{ backgroundColor: `color-mix(in oklab, ${habit.color} 15%, transparent)` }}
                >
                  {habit.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn('truncate text-sm font-medium', done && 'text-muted-foreground line-through')}>
                    {habit.name}
                  </p>
                  <p className="text-muted-foreground text-xs capitalize">
                    {isMulti ? `${count}/${habit.target_count} today` : habit.cadence}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={done ? 'secondary' : 'outline'}
                  aria-pressed={done}
                  aria-label={
                    isMulti
                      ? `Log ${habit.name} (${count} of ${habit.target_count})`
                      : `${done ? 'Undo' : 'Complete'} ${habit.name}`
                  }
                  disabled={checkHabit.isPending}
                  onClick={() => checkHabit.mutate(habit)}
                >
                  {done ? (
                    <>
                      <Check className="size-3.5" /> Done
                    </>
                  ) : isMulti ? (
                    `+1 (${count}/${habit.target_count})`
                  ) : (
                    'Check'
                  )}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

export function DashboardPage() {
  const { user, profile } = useAuth()
  const sessionsQuery = useStudySessions()
  const achievementsQuery = useAchievements()
  const squadQuery = useMySquad()
  const boardQuery = useSquadBoard(Boolean(squadQuery.data), { poll: false })

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] ?? 'there'
  const sessionsData = sessionsQuery.data
  const focusStats = React.useMemo(() => computeFocusStats(sessionsData ?? []), [sessionsData])
  const badges = achievementsQuery.data ? badgeProgress(achievementsQuery.data) : null

  const activeTimer = user ? readActiveTimerBanner(user.id) : null
  const focusingMates = (boardQuery.data ?? []).filter((member) => !member.isMe && member.isFocusing)

  const streak = effectiveStreak(profile)
  const freezes = profile ? (heldFreezes(profile) ?? 0) : 0
  const protectedToday = isStreakProtected(profile)

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greetingFor(new Date().getHours())}, ${firstName}`}
        description="Focus deeply, keep your habits alive, and stay accountable with your squad."
        actions={
          <Button asChild>
            <Link to="/app/focus">
              <Play /> {activeTimer ? 'Open timer' : 'Start focus'}
            </Link>
          </Button>
        }
      />

      <ProgressHud
        xp={profile?.xp ?? 0}
        streak={{ days: streak, best: profile?.longest_streak ?? 0, freezes, protectedToday }}
        focus={
          sessionsQuery.isLoading
            ? null
            : { todayMinutes: focusStats.todayMinutes, weekMinutes: focusStats.weekMinutes }
        }
        badges={badges}
      />

      <HeroCard data-tour="focus-cta" tone="primary">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] uppercase">
                <Timer aria-hidden className="text-primary size-3.5" /> Focus session
              </p>
              {activeTimer ? <Badge variant="success">Running</Badge> : null}
              {focusingMates.length > 0 ? (
                <Badge variant="secondary">
                  {focusingMates.length} squadmate{focusingMates.length === 1 ? '' : 's'} focusing now
                </Badge>
              ) : null}
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              {activeTimer
                ? activeTimer.label
                : focusStats.todayMinutes > 0
                  ? `${formatMinutes(focusStats.todayMinutes)} focused today — ready for another block?`
                  : 'Ready to start your first focus block today?'}
            </h2>
            <p className="text-muted-foreground text-sm">
              Choose a Pomodoro cycle or open-ended Deep Work with offline ambient sound.
              {focusingMates.length > 0
                ? ` Live right now: ${focusingMates.map((m) => `@${m.handle}`).join(', ')}.`
                : ''}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild size="lg">
              <Link to="/app/focus">
                <Play /> {activeTimer ? 'Return to timer' : 'Start focusing'}
              </Link>
            </Button>
          </div>
        </CardContent>
      </HeroCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <TodayHabitsCard />
        </div>
        <div className="space-y-4 lg:col-span-2">
          <SquadCard />
          <SectionCard
            icon={Trophy}
            title="Streaks & badges"
            description="Every focus session and habit check-in counts toward your streak."
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/app/achievements">
                  View <ArrowRight />
                </Link>
              </Button>
            }
          >
            <div className="flex items-center justify-between text-sm">
              <span className="inline-flex items-center gap-2 font-medium">
                <Flame aria-hidden className="text-streak size-4" />
                {streak > 0 ? `${streak}-day streak active` : 'No active streak yet'}
              </span>
              <span className="text-muted-foreground tabular-nums">
                {badges ? `${badges.unlocked}/${badges.total} badges` : '—'}
              </span>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
