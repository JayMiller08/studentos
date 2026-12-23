import { format, parseISO } from 'date-fns'
import { CalendarDays } from 'lucide-react'
import * as React from 'react'
import { SectionCard } from '@/components/ui/section-card'
import { buildHeatmapDays, type HeatmapPoint } from '@/lib/profile-social'
import { cn } from '@/lib/utils'

const LEVEL_STYLES: Record<HeatmapPoint['level'], string> = {
  0: 'bg-muted',
  1: 'bg-primary/25',
  2: 'bg-primary/50',
  3: 'bg-primary/75',
  4: 'bg-primary',
}

const LEVEL_LABELS: Record<HeatmapPoint['level'], string> = {
  0: 'Rest day',
  1: 'Light activity',
  2: 'Steady focus',
  3: 'Strong day',
  4: 'Peak day',
}

export interface ConsistencyHeatmapProps {
  entries: ReadonlyArray<{ date: string; level: number }>
  className?: string
}

/**
 * GitHub-style 12-week study consistency heatmap. Uses luminance-graduated
 * semantic fills so it works across light/dark themes and color-blind viewers.
 * Never reveals private habit names or session notes.
 */
export function ConsistencyHeatmap({ entries, className }: ConsistencyHeatmapProps) {
  const days = React.useMemo(() => buildHeatmapDays(entries, 84), [entries])
  const activeDays = React.useMemo(() => days.filter((d) => d.level > 0).length, [days])
  const [selected, setSelected] = React.useState<HeatmapPoint | null>(null)

  const weeks = React.useMemo(() => {
    const groups: HeatmapPoint[][] = []
    for (let i = 0; i < days.length; i += 7) {
      groups.push(days.slice(i, i + 7))
    }
    return groups
  }, [days])

  const detailText = selected
    ? `${format(parseISO(selected.date), 'EEE, d MMM')} · ${LEVEL_LABELS[selected.level]}`
    : 'Hover or tap a day to inspect'

  return (
    <SectionCard
      data-tour="profile-heatmap"
      icon={CalendarDays}
      title="12-week consistency"
      description={`${activeDays} active day${activeDays === 1 ? '' : 's'} across focus blocks and habits`}
      className={className}
    >
      <div className="space-y-3">
        <div
          className="overflow-x-auto pb-1"
          role="group"
          aria-label={`Study consistency heatmap: ${activeDays} active days in the last 12 weeks`}
          onMouseLeave={() => setSelected(null)}
        >
          <div className="grid min-w-[260px] grid-cols-12 gap-1.5">
            {weeks.map((week, weekIdx) => (
              <div key={weekIdx} className="grid grid-rows-7 gap-1.5">
                {week.map((day) => {
                  const formatted = format(parseISO(day.date), 'EEE, d MMM')
                  const label = `${formatted}: ${LEVEL_LABELS[day.level]}`
                  const isActive = selected?.date === day.date
                  return (
                    <button
                      key={day.date}
                      type="button"
                      title={label}
                      aria-label={label}
                      onMouseEnter={() => setSelected(day)}
                      onFocus={() => setSelected(day)}
                      onBlur={() => setSelected(null)}
                      onClick={() => setSelected(day)}
                      className={cn(
                        'focus-visible:ring-ring/60 aspect-square w-full min-w-[14px] rounded-[4px] transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:outline-none',
                        LEVEL_STYLES[day.level],
                        isActive && 'ring-primary/60 scale-110 ring-2',
                      )}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium" aria-live="polite">
            {detailText}
          </span>
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden>
            <span>Less</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span key={lvl} className={cn('size-3 rounded-[3px]', LEVEL_STYLES[lvl])} />
            ))}
            <span>More</span>
          </div>
        </div>
      </div>
    </SectionCard>
  )
}
