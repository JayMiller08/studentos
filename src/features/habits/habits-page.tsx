import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { eachDayOfInterval, format, parseISO, subDays } from 'date-fns'
import { CalendarCheck, Check, Flame, Grid3x3, MoreHorizontal, Pencil, Plus, Sprout, Trash2 } from 'lucide-react'
import * as React from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { useAuth } from '@/app/providers/auth-provider'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ConfirmDialog } from '@/features/squad/confirm-dialog'
import { useAwardXp } from '@/hooks/use-award-xp'
import { useRealtimeTable } from '@/hooks/use-realtime'
import { HABIT_COLORS } from '@/lib/colors'
import { numberField } from '@/lib/forms'
import { queryKeys } from '@/lib/query-keys'
import { cn, toDateKey, todayKey } from '@/lib/utils'
import {
  completedThisPeriod,
  completionRate,
  habitsService,
  habitStreak,
} from '@/services/habits-service'
import type { Habit } from '@/types/models'

const HEATMAP_DAYS = 84 // 12 weeks displayed
const STREAK_FETCH_DAYS = 365 // 1 year fetched so streaks are not silently capped at 84 days
const EMOJI_CHOICES = ['✅', '📖', '💪', '😴', '💧', '🧘', '🏃', '🥗', '🧹', '💻', '🎸', '🌅']

const habitSchema = z.object({
  name: z.string().trim().min(2, 'Give the habit a name').max(80),
  emoji: z.string(),
  color: z.string(),
  cadence: z.enum(['daily', 'weekly', 'monthly']),
  targetCount: numberField(z.number().min(1).max(50)),
})
type HabitFormValues = z.input<typeof habitSchema>

function useHabits() {
  const { user } = useAuth()
  const userId = user?.id
  useRealtimeTable('habits', userId, userId ? queryKeys.habits(userId) : [])
  return useQuery({
    queryKey: queryKeys.habits(userId ?? ''),
    queryFn: () => habitsService.list(userId!),
    enabled: Boolean(userId),
  })
}

function useHabitLogs() {
  const { user } = useAuth()
  const userId = user?.id
  const from = toDateKey(subDays(new Date(), STREAK_FETCH_DAYS))
  const to = todayKey()
  useRealtimeTable('habit_logs', userId, userId ? queryKeys.allHabitLogs(userId) : [])
  return useQuery({
    queryKey: queryKeys.habitLogs(userId ?? '', from, to),
    queryFn: () => habitsService.listLogs(userId!, from, to),
    enabled: Boolean(userId),
  })
}

function HabitFormDialog({
  open,
  onOpenChange,
  editing,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: Habit | null
}) {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const form = useForm({
    resolver: zodResolver(habitSchema),
    defaultValues: {
      name: '',
      emoji: '✅',
      color: HABIT_COLORS[0],
      cadence: 'daily',
      targetCount: 1,
    } satisfies HabitFormValues,
  })

  React.useEffect(() => {
    if (!open) return
    if (editing) {
      form.reset({
        name: editing.name,
        emoji: editing.emoji,
        color: editing.color,
        cadence: editing.cadence,
        targetCount: editing.target_count,
      })
    } else {
      form.reset({
        name: '',
        emoji: '✅',
        color: HABIT_COLORS[0],
        cadence: 'daily',
        targetCount: 1,
      })
    }
  }, [open, editing, form])

  const saveHabit = useMutation({
    mutationFn: async (values: z.output<typeof habitSchema>) => {
      if (editing) {
        return habitsService.update(editing.id, {
          name: values.name,
          emoji: values.emoji,
          color: values.color,
          cadence: values.cadence,
          target_count: values.targetCount,
        })
      }
      return habitsService.create(user!.id, {
        name: values.name,
        emoji: values.emoji,
        color: values.color,
        cadence: values.cadence,
        target_count: values.targetCount,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.habits(user!.id) })
      toast.success(editing ? 'Habit updated' : 'Habit created')
      onOpenChange(false)
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Unable to save habit')
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit habit' : 'New habit'}</DialogTitle>
          <DialogDescription>Small, repeatable, kind to future-you.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((values) => saveHabit.mutate(values))}
            className="space-y-4"
            noValidate
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Morning focus block" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="emoji"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Icon</FormLabel>
                  <FormControl>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Habit icon">
                      {EMOJI_CHOICES.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          role="radio"
                          aria-checked={field.value === emoji}
                          onClick={() => field.onChange(emoji)}
                          className={cn(
                            'flex size-9 items-center justify-center rounded-lg border text-lg transition-colors',
                            field.value === emoji ? 'border-primary bg-primary/10' : 'hover:bg-accent',
                          )}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </FormControl>
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="cadence"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cadence</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="daily">Daily</SelectItem>
                        <SelectItem value="weekly">Weekly</SelectItem>
                        <SelectItem value="monthly">Monthly</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="targetCount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Times per period</FormLabel>
                    <FormControl>
                      <Input type="number" min={1} max={50} inputMode="numeric" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="color"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Color</FormLabel>
                  <FormControl>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Habit color">
                      {HABIT_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          role="radio"
                          aria-checked={field.value === color}
                          aria-label={`Color ${color}`}
                          onClick={() => field.onChange(color)}
                          className={cn(
                            'size-7 rounded-full border-2 transition-transform',
                            field.value === color ? 'border-foreground scale-110' : 'border-transparent',
                          )}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </FormControl>
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveHabit.isPending}>
                {editing ? <Check /> : <Plus />} {editing ? 'Save habit' : 'Create habit'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

export function HabitsPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const awardXp = useAwardXp()
  const { data: habitList = [] } = useHabits()
  const { data: logs = [] } = useHabitLogs()
  const [formOpen, setFormOpen] = React.useState(false)
  const [editingHabit, setEditingHabit] = React.useState<Habit | null>(null)

  const logByHabitAndDate = React.useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const log of logs) {
      const inner = map.get(log.habit_id) ?? new Map<string, number>()
      inner.set(log.log_date, (inner.get(log.log_date) ?? 0) + log.count)
      map.set(log.habit_id, inner)
    }
    return map
  }, [logs])

  const logDay = useMutation({
    mutationFn: ({ habit, dateKey }: { habit: Habit; dateKey: string }) =>
      habitsService.incrementLog(user!.id, habit.id, dateKey, habit.cadence === 'daily' ? habit.target_count : 1),
    onSuccess: (result, { habit, dateKey }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.allHabitLogs(user!.id) })
      if (result.completedNow) {
        void awardXp('habit_completed', `${habit.id}:${dateKey}`)
      }
    },
  })

  const removeHabit = useMutation({
    mutationFn: (id: string) => habitsService.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.habits(user!.id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.allHabitLogs(user!.id) })
      toast.success('Habit deleted')
    },
  })

  const last7Days = eachDayOfInterval({ start: subDays(new Date(), 6), end: new Date() })
  const heatmapDays = eachDayOfInterval({
    start: subDays(new Date(), HEATMAP_DAYS - 1),
    end: new Date(),
  })
  const logCountByDay = React.useMemo(() => {
    const map = new Map<string, number>()
    for (const log of logs) map.set(log.log_date, (map.get(log.log_date) ?? 0) + 1)
    return map
  }, [logs])

  function openCreate() {
    setEditingHabit(null)
    setFormOpen(true)
  }

  function openEdit(habit: Habit) {
    setEditingHabit(habit)
    setFormOpen(true)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Habits"
        description="Consistency beats intensity — every completed habit advances your streak"
        actions={
          <Button onClick={openCreate}>
            <Plus /> New habit
          </Button>
        }
      />

      {habitList.length === 0 ? (
        <EmptyState
          icon={Sprout}
          title="No habits yet"
          art="reading"
          description="Start with one tiny daily habit — 10 minutes of reading, drink water, sleep on time."
          action={
            <Button onClick={openCreate}>
              <Plus /> Create your first habit
            </Button>
          }
        />
      ) : (
        <>
          <Card data-tour="habits-week">
            <CardHeader>
              <CardTitle className="flex items-center gap-2.5 text-base">
                <CalendarCheck aria-hidden className="text-primary" /> This week
              </CardTitle>
              <CardDescription>
                Tap any day to check off — multi-count habits step up by +1 until complete
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table variant="grid" className="min-w-130">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-56 text-left">Habit</TableHead>
                    {last7Days.map((day) => (
                      <TableHead key={toDateKey(day)} className="text-center">
                        <span className={cn(toDateKey(day) === todayKey() && 'text-primary font-semibold')}>
                          {format(day, 'EEEEE')}
                          <br />
                          {format(day, 'd')}
                        </span>
                      </TableHead>
                    ))}
                    <TableHead className="w-20 text-right">Streak</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {habitList.map((habit) => {
                    const dayMap = logByHabitAndDate.get(habit.id) ?? new Map<string, number>()
                    const completedDates = new Set(
                      [...dayMap.entries()]
                        .filter(([, count]) => count >= (habit.cadence === 'daily' ? habit.target_count : 1))
                        .map(([day]) => day),
                    )
                    const streak = habitStreak(habit, logs)
                    const rate = completionRate(completedDates, habit.created_at, 30)
                    const period = completedThisPeriod(habit, logs)
                    const streakSuffix = habit.cadence === 'daily' ? '' : habit.cadence === 'weekly' ? 'w' : 'm'
                    return (
                      <TableRow key={habit.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span
                              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-base"
                              style={{ backgroundColor: `color-mix(in oklab, ${habit.color} 15%, transparent)` }}
                              aria-hidden
                            >
                              {habit.emoji}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{habit.name}</p>
                              <p className="text-muted-foreground text-xs">
                                {habit.cadence === 'daily'
                                  ? `${rate}% last 30 days${habit.target_count > 1 ? ` · ${habit.target_count}/day` : ''}`
                                  : `${period.count}/${habit.target_count} this ${habit.cadence === 'weekly' ? 'week' : 'month'}`}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        {last7Days.map((day) => {
                          const dayKey = toDateKey(day)
                          const count = dayMap.get(dayKey) ?? 0
                          const isMulti = habit.cadence === 'daily' && habit.target_count > 1
                          const done = count >= (isMulti ? habit.target_count : 1)
                          return (
                            <TableCell key={dayKey} className="text-center">
                              <button
                                type="button"
                                aria-label={
                                  isMulti
                                    ? `${habit.name} on ${format(day, 'EEEE d MMMM')}: ${count} of ${habit.target_count}`
                                    : `${habit.name} on ${format(day, 'EEEE d MMMM')}: ${done ? 'done' : 'not done'}`
                                }
                                aria-pressed={done}
                                onClick={() => logDay.mutate({ habit, dateKey: dayKey })}
                                className={cn(
                                  'inline-flex size-7 items-center justify-center rounded-md border text-[11px] font-semibold transition-colors',
                                  done
                                    ? 'border-transparent text-white'
                                    : count > 0
                                      ? 'border-primary/50 text-foreground bg-primary/10'
                                      : 'hover:bg-accent',
                                )}
                                style={done ? { backgroundColor: habit.color } : undefined}
                              >
                                {done ? (
                                  <Check className="size-4" strokeWidth={3} />
                                ) : isMulti && count > 0 ? (
                                  count
                                ) : null}
                              </button>
                            </TableCell>
                          )
                        })}
                        <TableCell className="text-right">
                          {streak > 0 ? (
                            <span className="text-warning-foreground dark:text-warning inline-flex items-center gap-1 text-sm font-semibold tabular-nums">
                              <Flame aria-hidden className="size-4" /> {streak}
                              {streakSuffix}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-sm">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`Options for ${habit.name}`}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => openEdit(habit)}>
                                <Pencil /> Edit habit
                              </DropdownMenuItem>
                              <ConfirmDialog
                                trigger={
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onSelect={(event) => event.preventDefault()}
                                  >
                                    <Trash2 /> Delete habit
                                  </DropdownMenuItem>
                                }
                                title={`Delete "${habit.name}"?`}
                                description="Its check-in history will be removed from your heatmap."
                                confirmLabel="Delete"
                                destructive
                                onConfirm={() => removeHabit.mutate(habit.id)}
                              />
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card data-tour="habits-heatmap">
            <CardHeader>
              <CardTitle className="flex items-center gap-2.5 text-base">
                <Grid3x3 aria-hidden className="text-primary" /> Last 12 weeks
              </CardTitle>
              <CardDescription>Habit completions per day, across all habits</CardDescription>
            </CardHeader>
            <CardContent>
              <div
                className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1"
                role="img"
                aria-label="Habit completion heatmap for the last 12 weeks"
              >
                {heatmapDays.map((day) => {
                  const dayKey = toDateKey(day)
                  const count = logCountByDay.get(dayKey) ?? 0
                  const intensity = habitList.length === 0 ? 0 : Math.min(1, count / habitList.length)
                  return (
                    <Tooltip key={dayKey}>
                      <TooltipTrigger asChild>
                        <div
                          className="size-3.5 rounded-[4px]"
                          style={{
                            backgroundColor:
                              count === 0
                                ? 'var(--muted)'
                                : `color-mix(in oklab, var(--primary) ${25 + intensity * 75}%, var(--muted))`,
                          }}
                        />
                      </TooltipTrigger>
                      <TooltipContent>
                        {format(parseISO(dayKey), 'd MMM')}: {count} completion{count === 1 ? '' : 's'}
                      </TooltipContent>
                    </Tooltip>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <HabitFormDialog open={formOpen} onOpenChange={setFormOpen} editing={editingHabit} />
    </div>
  )
}
