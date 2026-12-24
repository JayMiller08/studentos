import { describe, expect, it } from 'vitest'
import migration00027 from '../../../supabase/migrations/00027_squad_quests.sql?raw'
import {
  activeSquadQuests,
  formatSquadQuestValue,
  scaleSquadQuestTarget,
  SQUAD_QUEST_CATALOGUE,
  SQUAD_QUEST_MESSAGES,
  SQUAD_SWEEP_QUEST_ID,
  SQUAD_SWEEP_REWARD,
  squadQuestRotation,
  squadWeekIndex,
} from '@/lib/squad-quests'

const sql27 = migration00027.replace(/--[^\n]*/g, '')

describe('lib/squad-quests.ts helpers', () => {
  it('returns 3 active quests (one per slot) for any week', () => {
    const active = activeSquadQuests(new Date('2026-12-24T12:00:00Z'))
    expect(active).toHaveLength(3)
    expect(active.map((q) => q.slot)).toEqual([0, 1, 2])
    expect(active.map((q) => q.metric)).toEqual(['focus_minutes', 'active_days', 'weekly_xp'])
  })

  it('rotates deterministically across weeks', () => {
    const idx = squadWeekIndex(new Date('2026-12-24T12:00:00Z'))
    expect(idx).toBeGreaterThan(0)
    expect(squadQuestRotation(0, 0)).toBe(0)
    expect(squadQuestRotation(0, 3)).toBe(0)
    expect(squadQuestRotation(1, 2)).toBe(0)
    expect(squadQuestRotation(2, 4)).toBe(0)
  })

  it('scales targets with a floor of 3 members to prevent solo-farming', () => {
    expect(scaleSquadQuestTarget(60, 1)).toBe(180)
    expect(scaleSquadQuestTarget(60, 2)).toBe(180)
    expect(scaleSquadQuestTarget(60, 3)).toBe(180)
    expect(scaleSquadQuestTarget(60, 4)).toBe(240)
    expect(scaleSquadQuestTarget(60, 6)).toBe(360)
  })

  it('formats focus minutes, active days, and weekly XP cleanly', () => {
    expect(formatSquadQuestValue('focus_minutes', 45)).toBe('45m')
    expect(formatSquadQuestValue('focus_minutes', 60)).toBe('1h')
    expect(formatSquadQuestValue('focus_minutes', 135)).toBe('2h 15m')
    expect(formatSquadQuestValue('active_days', 1)).toBe('1 day')
    expect(formatSquadQuestValue('active_days', 9)).toBe('9 days')
    expect(formatSquadQuestValue('weekly_xp', 600)).toBe('600 XP')
  })
})

describe('00027 squad quests SQL matches lib/squad-quests.ts', () => {
  it('contains every catalogue quest with matching slot, ordinal, metric, target, and reward', () => {
    for (const q of SQUAD_QUEST_CATALOGUE) {
      const pattern = new RegExp(
        `'${q.id}',\\s*${q.slot},\\s*${q.ordinal},[^)]*'${q.metric}',\\s*${q.perMemberTarget},\\s*${q.reward}\\)`,
      )
      expect(sql27).toMatch(pattern)
    }
  })

  it('decouples from 00017 quest_week() by using user_week_window()', () => {
    expect(sql27).toContain('public.user_week_window(v_user)')
    expect(sql27).not.toContain('public.quest_week(')
  })

  it('enforces scaling floor of 3, sweep reward, and anti-freeride message', () => {
    expect(sql27).toContain('greatest(3, v_member_count)')
    expect(sql27).toContain(`'${SQUAD_SWEEP_QUEST_ID}'`)
    expect(sql27).toContain(`v_reward := ${SQUAD_SWEEP_REWARD};`)
    expect(sql27).toContain(SQUAD_QUEST_MESSAGES.mustContribute)
  })

  it('locks catalogue writes and exposes only squad_quests() and claim_squad_quest() to authenticated', () => {
    expect(sql27).toContain('alter table public.squad_quest_catalogue enable row level security;')
    expect(sql27).toContain('revoke insert, update, delete on public.squad_quest_catalogue from anon, authenticated;')
    expect(sql27).toContain('grant execute on function public.squad_quests() to authenticated;')
    expect(sql27).toContain('revoke all on function public.squad_quests() from anon;')
    expect(sql27).toContain('grant execute on function public.claim_squad_quest(text) to authenticated;')
    expect(sql27).toContain('revoke all on function public.claim_squad_quest(text) from anon;')
  })
})
