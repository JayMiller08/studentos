import { SQUAD_MIN, studyWeek } from '@/lib/squads'

/**
 * Squad Quests — weekly rotating co-op goals (Mon–Sun) shared by a squad.
 *
 * The database is the authority (migration 00027): progress is counted from
 * server-owned rows (`study_sessions`, `xp_ledger`) and rewards are paid once
 * per member per week through `award_xp`. This module mirrors the catalogue,
 * rotation, scaling, and formatting for demo mode and UI display;
 * `squad-quests-sql.test.ts` fails if the two drift.
 */

export type SquadQuestMetric = 'focus_minutes' | 'active_days' | 'weekly_xp'

export interface SquadQuestDefinition {
  id: string
  slot: 0 | 1 | 2
  ordinal: number
  title: string
  description: string
  metric: SquadQuestMetric
  /** Multiplied by `Math.max(SQUAD_MIN, memberCount)` to get the squad target. */
  perMemberTarget: number
  reward: number
}

export const SQUAD_SWEEP_QUEST_ID = 'squad-sweep'
export const SQUAD_SWEEP_REWARD = 75

export const SQUAD_QUEST_MESSAGES = {
  notInSquad: "You're not in a squad.",
  unknownQuest: 'Unknown squad quest.',
  notThisWeek: "That quest is not on this week's board.",
  notDoneYet: 'Your squad has not reached this goal yet.',
  mustContribute: 'Log at least one focus session or study activity this week to claim squad rewards.',
  sweepNotReady: 'Complete all 3 squad quests this week to unlock the sweep bonus.',
} as const

export const SQUAD_QUEST_CATALOGUE: readonly SquadQuestDefinition[] = [
  // Slot 0 — Collective focus time (minutes)
  {
    id: 'squad-focus-60',
    slot: 0,
    ordinal: 0,
    title: 'Focus sprint',
    description: 'Log collective focus time across the squad this week.',
    metric: 'focus_minutes',
    perMemberTarget: 60,
    reward: 60,
  },
  {
    id: 'squad-focus-90',
    slot: 0,
    ordinal: 1,
    title: 'Deep focus push',
    description: 'Stack focused study minutes together all week.',
    metric: 'focus_minutes',
    perMemberTarget: 90,
    reward: 75,
  },
  {
    id: 'squad-focus-120',
    slot: 0,
    ordinal: 2,
    title: 'Focus marathon',
    description: 'Reach 2 hours of focus time per member as a squad.',
    metric: 'focus_minutes',
    perMemberTarget: 120,
    reward: 90,
  },

  // Slot 1 — Collective active study days (squad streaks)
  {
    id: 'squad-days-3',
    slot: 1,
    ordinal: 0,
    title: 'Show up together',
    description: 'Keep squad streaks alive across active study days this week.',
    metric: 'active_days',
    perMemberTarget: 3,
    reward: 60,
  },
  {
    id: 'squad-days-4',
    slot: 1,
    ordinal: 1,
    title: 'Consistency crew',
    description: 'Build collective study days together before Monday resets.',
    metric: 'active_days',
    perMemberTarget: 4,
    reward: 80,
  },

  // Slot 2 — Combined squad XP / focus points
  {
    id: 'squad-xp-100',
    slot: 2,
    ordinal: 0,
    title: 'Point rally',
    description: 'Earn combined squad XP from focus, habits, and study sessions.',
    metric: 'weekly_xp',
    perMemberTarget: 100,
    reward: 50,
  },
  {
    id: 'squad-xp-150',
    slot: 2,
    ordinal: 1,
    title: 'Momentum surge',
    description: 'Push your squad weekly XP total over the line together.',
    metric: 'weekly_xp',
    perMemberTarget: 150,
    reward: 65,
  },
  {
    id: 'squad-xp-200',
    slot: 2,
    ordinal: 2,
    title: 'Squad overdrive',
    description: 'Rack up squad focus points and XP as a team this week.',
    metric: 'weekly_xp',
    perMemberTarget: 200,
    reward: 80,
  },
  {
    id: 'squad-xp-250',
    slot: 2,
    ordinal: 3,
    title: 'Peak week',
    description: 'Hit a big collective XP milestone before Sunday night.',
    metric: 'weekly_xp',
    perMemberTarget: 250,
    reward: 95,
  },
] as const

const WEEK_EPOCH_MS = Date.UTC(2024, 0, 1) // 2024-01-01 was a Monday

/** Whole weeks elapsed since Monday 2024-01-01, matching SQL `(monday - date '2024-01-01') / 7`. */
export function squadWeekIndex(now: Date = new Date()): number {
  const { key } = studyWeek(now)
  const [y, m, d] = key.split('-').map(Number)
  const mondayUtc = Date.UTC(y!, (m ?? 1) - 1, d ?? 1)
  return Math.max(0, Math.floor((mondayUtc - WEEK_EPOCH_MS) / (7 * 24 * 60 * 60 * 1000)))
}

/** Which ordinal in a slot is active for a given week index. */
export function squadQuestRotation(slot: 0 | 1 | 2, weekIndex: number): number {
  const poolSize = SQUAD_QUEST_CATALOGUE.filter((q) => q.slot === slot).length
  if (poolSize === 0) return 0
  return ((weekIndex % poolSize) + poolSize) % poolSize
}

/** The 3 active squad quests for the given week. */
export function activeSquadQuests(now: Date = new Date()): SquadQuestDefinition[] {
  const index = squadWeekIndex(now)
  return ([0, 1, 2] as const)
    .map((slot) => {
      const ordinal = squadQuestRotation(slot, index)
      return SQUAD_QUEST_CATALOGUE.find((q) => q.slot === slot && q.ordinal === ordinal)!
    })
    .filter(Boolean)
}

/** Scale a per-member target by squad size, floored at `SQUAD_MIN` (3) to prevent solo-farming. */
export function scaleSquadQuestTarget(perMemberTarget: number, memberCount: number): number {
  return perMemberTarget * Math.max(SQUAD_MIN, memberCount)
}

/** Human-readable unit formatting for progress, targets, and contributor badges. */
export function formatSquadQuestValue(metric: SquadQuestMetric, value: number): string {
  const safe = Math.max(0, Math.round(value))
  switch (metric) {
    case 'focus_minutes': {
      if (safe >= 60) {
        const hours = Math.floor(safe / 60)
        const mins = safe % 60
        return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
      }
      return `${safe}m`
    }
    case 'active_days':
      return `${safe} ${safe === 1 ? 'day' : 'days'}`
    case 'weekly_xp':
      return `${safe.toLocaleString()} XP`
  }
}
