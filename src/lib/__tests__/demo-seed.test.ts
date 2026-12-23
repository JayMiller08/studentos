// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { ensureDemoSeed } from '@/lib/demo-seed'
import { localDb } from '@/lib/local-db'
import { BADGES } from '@/services/gamification-service'

const USER = '00000000-0000-4000-8000-000000000001'
const mine = { filters: [{ column: 'user_id', op: 'eq' as const, value: USER }] }

type Row = { id: string; created_at: string; updated_at: string; [key: string]: unknown }
const rows = (table: string, options = mine) => localDb.list<Row>(table, options)

beforeEach(() => {
  localStorage.clear()
})

describe('focused demo seed', () => {
  it('seeds focus sessions, habits (including multi-count), active badges, and ledger', () => {
    ensureDemoSeed(USER)
    expect(rows('study_sessions').length).toBeGreaterThanOrEqual(6)
    expect(rows('pomodoro_sessions').length).toBeGreaterThanOrEqual(4)
    expect(rows('habits').length).toBeGreaterThanOrEqual(4)
    expect(rows('habits').some((h) => Number(h.target_count) > 1)).toBe(true)

    const badges = rows('achievements')
    const catalogue = new Set(BADGES.map((b) => b.id))
    expect(badges.length).toBeGreaterThan(0)
    for (const badge of badges) expect(catalogue.has(String(badge.badge_id))).toBe(true)

    const ledgerKeys = rows('xp_ledger').map((row) => `${row.event}|${row.source_id}`)
    expect(new Set(ledgerKeys).size).toBe(ledgerKeys.length)
  })

  it('seeds a squad with live co-focusing peers and sample activity', async () => {
    ensureDemoSeed(USER)
    const { squadService } = await import('@/services/squad-service')
    expect(await squadService.mine(USER)).toMatchObject({ name: 'Focus Crew', role: 'owner', memberCount: 4 })
    const board = await squadService.board(USER)
    expect(board.filter((member) => member.isFocusing).length).toBeGreaterThanOrEqual(1)
    const feed = await squadService.activityFeed(USER)
    expect(feed.length).toBeGreaterThanOrEqual(1)
  })

  it('is idempotent when called repeatedly', () => {
    ensureDemoSeed(USER)
    const sessionCount = rows('study_sessions').length
    const habitCount = rows('habits').length
    ensureDemoSeed(USER)
    ensureDemoSeed(USER)
    expect(rows('study_sessions')).toHaveLength(sessionCount)
    expect(rows('habits')).toHaveLength(habitCount)
    expect(rows('squads', { filters: [] })).toHaveLength(1)
  })
})
