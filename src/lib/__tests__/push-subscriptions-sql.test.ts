import { describe, expect, it } from 'vitest'
import sql from '../../../supabase/migrations/00028_push_subscriptions.sql?raw'

describe('00028_push_subscriptions.sql security invariants', () => {
  it('enables RLS and enforces owner-only policies on push_subscriptions', () => {
    expect(sql).toMatch(/alter table public\.push_subscriptions enable row level security/i)
    expect(sql).toMatch(/create policy "push_subscriptions_select_own"[\s\S]*?auth\.uid\(\) = user_id/i)
    expect(sql).toMatch(/create policy "push_subscriptions_insert_own"[\s\S]*?auth\.uid\(\) = user_id/i)
    expect(sql).toMatch(/create policy "push_subscriptions_update_own"[\s\S]*?auth\.uid\(\) = user_id/i)
    expect(sql).toMatch(/create policy "push_subscriptions_delete_own"[\s\S]*?auth\.uid\(\) = user_id/i)
  })

  it('requires https endpoints and pins search_path on security definer RPCs', () => {
    expect(sql).toMatch(/endpoint like 'https:\/\/%'/i)
    expect(sql).toMatch(/create or replace function public\.upsert_push_subscription[\s\S]*?set search_path = public, pg_temp/i)
    expect(sql).toMatch(/create or replace function public\.remove_push_subscription[\s\S]*?set search_path = public, pg_temp/i)
    expect(sql).toMatch(/revoke all on function public\.upsert_push_subscription\([^)]+\) from anon/i)
    expect(sql).toMatch(/revoke all on function public\.remove_push_subscription\([^)]+\) from anon/i)
  })
})
