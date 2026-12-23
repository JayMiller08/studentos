import { type Filter, type ListOptions, localDb } from '@/lib/local-db'
import { requestGuard } from '@/lib/request-guard'
import { supabase } from '@/lib/supabase'

export type { Filter, FilterOp, ListOptions, OrderBy } from '@/lib/local-db'

/**
 * Unified table access.
 *
 * Every feature service goes through `table<Row>(name)`, which talks to
 * Supabase (PostgREST + RLS) when configured and to the local demo store
 * otherwise. This keeps feature code identical across both modes and gives
 * the app a real offline/demo story.
 */

export class DbError extends Error {
  readonly table: string
  readonly operation: string
  /** Postgres SQLSTATE code (e.g. '23505' for a unique-constraint violation), when available. */
  readonly code?: string
  /** The database's own message, without the table/operation prefix. */
  readonly detail: string

  constructor(tableName: string, operation: string, cause: string, code?: string) {
    super(`${operation} on "${tableName}" failed: ${cause}`)
    this.name = 'DbError'
    this.table = tableName
    this.operation = operation
    this.code = code
    this.detail = cause
  }
}

/** Postgres SQLSTATE for "unique_violation" — e.g. clicking the same toggle twice. */
const UNIQUE_VIOLATION = '23505'

/**
 * Raised by the `enforce_plan_limit` trigger (migration 00010). Custom class so
 * it is distinguishable from a genuine constraint violation, and so the
 * message — which is written for the student — can be shown as-is.
 */
const PLAN_LIMIT = 'PL001'

/**
 * Raised by the `profiles_guard_progress` trigger (migration 00016) when a
 * client write names XP, level or a streak field. Those change only through
 * `record_activity`, `unlock_badge` and quiz grading.
 */
export const PROGRESS_LOCKED = 'XP001'

/**
 * Raised by the `squad_members_enforce_size` trigger (migration 00020) when a
 * squad already has six members. The sentence is the student's to read.
 */
export const SQUAD_FULL = 'SQ001'

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof DbError && error.code === UNIQUE_VIOLATION
}

/** True when the database refused a write because the plan's cap was reached. */
export function isPlanLimitError(error: unknown): boolean {
  return error instanceof DbError && error.code === PLAN_LIMIT
}

/** True when a write tried to set progress the server owns. */
export function isProgressLockedError(error: unknown): boolean {
  return error instanceof DbError && error.code === PROGRESS_LOCKED
}

/** True when a squad had no room left. */
export function isSquadFullError(error: unknown): boolean {
  return error instanceof DbError && error.code === SQUAD_FULL
}

/**
 * Translate an internal database error into a short, plain-language message
 * safe to show end users — never the raw Postgres/table/column details.
 * Callers that know the specific context (e.g. "this habit is already logged
 * today") should catch and handle the error themselves; this is the generic
 * fallback used by the global mutation error handler.
 */
export function friendlyDbErrorMessage(error: unknown): string {
  if (isUniqueViolation(error)) return "That's already saved — no changes needed."
  // The plan-limit, progress and squad-size triggers raise sentences written
  // for the student, so they are the database messages worth showing verbatim.
  if (isPlanLimitError(error) || isProgressLockedError(error) || isSquadFullError(error)) {
    return (error as DbError).detail
  }
  if (error instanceof DbError) return 'Something went wrong saving your changes. Please try again.'
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export interface Identifiable {
  id: string
}

export interface TableClient<Row extends Identifiable> {
  list(options?: ListOptions): Promise<Row[]>
  get(id: string): Promise<Row | null>
  insert(values: Record<string, unknown>): Promise<Row>
  /**
   * Insert rows without reading them back.
   *
   * `insert` asks PostgREST for the inserted row, and RETURNING needs SELECT
   * permission, which a table such as `quiz_questions` (answer key unreadable)
   * withholds. Since 00016 no client may write questions at all — only
   * quiz-generate does — so today this serves demo mode's local quizzes.
   */
  insertMany(rows: Record<string, unknown>[]): Promise<void>
  upsert(values: Record<string, unknown> & { id: string }): Promise<Row>
  update(id: string, patch: Record<string, unknown>): Promise<Row>
  remove(id: string): Promise<void>
  count(filters?: Filter[]): Promise<number>
}

/* eslint-disable @typescript-eslint/no-explicit-any -- PostgREST builder is
   dynamically typed without generated schema types; rows are cast at this
   single boundary. */

function applyFilters(query: any, filters: Filter[] | undefined): any {
  if (!filters) return query
  let q = query
  for (const f of filters) {
    switch (f.op) {
      case 'eq':
        q = q.eq(f.column, f.value)
        break
      case 'neq':
        q = q.neq(f.column, f.value)
        break
      case 'gt':
        q = q.gt(f.column, f.value)
        break
      case 'gte':
        q = q.gte(f.column, f.value)
        break
      case 'lt':
        q = q.lt(f.column, f.value)
        break
      case 'lte':
        q = q.lte(f.column, f.value)
        break
      case 'in':
        q = q.in(f.column, f.value as unknown[])
        break
      case 'like': {
        const escaped = String(f.value).replace(/[\\%_]/g, '\\$&')
        q = q.ilike(f.column, `%${escaped}%`)
        break
      }
      case 'is':
        q = q.is(f.column, f.value)
        break
    }
  }
  return q
}

function supabaseTable<Row extends Identifiable>(tableName: string): TableClient<Row> {
  const client = supabase!
  return {
    async list(options: ListOptions = {}) {
      // Explicit caller range/limit: single page fetch.
      if (options.offset !== undefined || options.limit !== undefined) {
        let query: any = client.from(tableName).select('*')
        query = applyFilters(query, options.filters)
        if (options.orderBy) {
          query = query.order(options.orderBy.column, {
            ascending: options.orderBy.ascending ?? true,
          })
        }
        if (options.offset !== undefined) {
          query = query.range(options.offset, options.offset + (options.limit ?? 1000) - 1)
        } else if (options.limit !== undefined) {
          query = query.limit(options.limit)
        }
        const { data, error } = await query
        if (error) throw new DbError(tableName, 'list', error.message, error.code)
        return (data ?? []) as Row[]
      }

      // Auto-paginate unpaged reads so long-term histories never silently truncate at 1,000 rows.
      const PAGE_SIZE = 1000
      const MAX_PAGES = 10
      const all: Row[] = []
      for (let page = 0; page < MAX_PAGES; page += 1) {
        let query: any = client.from(tableName).select('*')
        query = applyFilters(query, options.filters)
        if (options.orderBy) {
          query = query.order(options.orderBy.column, {
            ascending: options.orderBy.ascending ?? true,
          })
        }
        const from = page * PAGE_SIZE
        query = query.range(from, from + PAGE_SIZE - 1)
        const { data, error } = await query
        if (error) throw new DbError(tableName, 'list', error.message, error.code)
        const chunk = (data ?? []) as Row[]
        all.push(...chunk)
        if (chunk.length < PAGE_SIZE) break
      }
      return all
    },

    async get(id: string) {
      const { data, error } = await client.from(tableName).select('*').eq('id', id).maybeSingle()
      if (error) throw new DbError(tableName, 'get', error.message, error.code)
      return (data as Row | null) ?? null
    },

    async insert(values) {
      const { data, error } = await client.from(tableName).insert(values).select().single()
      if (error) throw new DbError(tableName, 'insert', error.message, error.code)
      return data as Row
    },

    async insertMany(rows) {
      if (rows.length === 0) return
      // No `.select()`: supabase-js then sends `Prefer: return=minimal`, which
      // is what keeps this working on a table the caller may not read.
      const { error } = await client.from(tableName).insert(rows)
      if (error) throw new DbError(tableName, 'insertMany', error.message, error.code)
    },

    async upsert(values) {
      const { data, error } = await client.from(tableName).upsert(values).select().single()
      if (error) throw new DbError(tableName, 'upsert', error.message, error.code)
      return data as Row
    },

    async update(id, patch) {
      const { data, error } = await client
        .from(tableName)
        .update(patch)
        .eq('id', id)
        .select()
        .single()
      if (error) throw new DbError(tableName, 'update', error.message, error.code)
      return data as Row
    },

    async remove(id) {
      const { error } = await client.from(tableName).delete().eq('id', id)
      if (error) throw new DbError(tableName, 'remove', error.message, error.code)
    },

    async count(filters) {
      let query: any = client.from(tableName).select('id', { count: 'exact', head: true })
      query = applyFilters(query, filters)
      const { count, error } = await query
      if (error) throw new DbError(tableName, 'count', error.message, error.code)
      return count ?? 0
    },
  }
}

/* eslint-enable @typescript-eslint/no-explicit-any */

function localTable<Row extends Identifiable>(tableName: string): TableClient<Row> {
  type LocalRow = Row & { created_at: string; updated_at: string; [key: string]: unknown }
  return {
    list: async (options) => localDb.list<LocalRow>(tableName, options),
    get: async (id) => localDb.get<LocalRow>(tableName, id),
    insert: async (values) => localDb.insert<LocalRow>(tableName, values),
    insertMany: async (rows) => {
      for (const row of rows) localDb.insert<LocalRow>(tableName, row)
    },
    upsert: async (values) => localDb.upsert<LocalRow>(tableName, values),
    update: async (id, patch) => localDb.update<LocalRow>(tableName, id, patch),
    remove: async (id) => {
      localDb.remove(tableName, id)
    },
    count: async (filters) => localDb.count(tableName, filters),
  }
}

/**
 * Route every call through the shared request guard.
 *
 * Written out method by method rather than with a Proxy so it stays typed —
 * adding a method to TableClient without guarding it becomes a compile error
 * instead of a silent hole in the rate limiting.
 */
function guarded<Row extends Identifiable>(client: TableClient<Row>): TableClient<Row> {
  return {
    list: (options) => requestGuard.run(() => client.list(options)),
    get: (id) => requestGuard.run(() => client.get(id)),
    insert: (values) => requestGuard.run(() => client.insert(values)),
    insertMany: (rows) => requestGuard.run(() => client.insertMany(rows)),
    upsert: (values) => requestGuard.run(() => client.upsert(values)),
    update: (id, patch) => requestGuard.run(() => client.update(id, patch)),
    remove: (id) => requestGuard.run(() => client.remove(id)),
    count: (filters) => requestGuard.run(() => client.count(filters)),
  }
}

export function table<Row extends Identifiable>(tableName: string): TableClient<Row> {
  // Demo mode reads localStorage — no network to protect, and queuing it would
  // only make the offline experience feel worse.
  return supabase ? guarded(supabaseTable<Row>(tableName)) : localTable<Row>(tableName)
}

/**
 * Call a Postgres function through PostgREST, e.g. `record_activity`.
 *
 * Supabase only: demo mode has no database to run functions in, so callers
 * keep a local twin and choose between the two themselves, as quiz grading
 * already does. Always resolves to rows — a function that `returns table`
 * comes back as an array, a scalar one as a single value, which is wrapped.
 */
export async function rpc<Row>(name: string, args: Record<string, unknown>): Promise<Row[]> {
  const client = supabase
  if (!client) throw new Error(`rpc("${name}") needs a Supabase project; demo mode must use its local twin.`)
  return requestGuard.run(async () => {
    const { data, error } = await client.rpc(name, args)
    if (error) throw new DbError(name, 'rpc', error.message, error.code)
    if (data === null || data === undefined) return []
    return (Array.isArray(data) ? data : [data]) as Row[]
  })
}

/** Convenience: filter rows to the signed-in user. Supabase RLS enforces this
 * server-side regardless; the explicit filter keeps demo mode identical and
 * lets PostgREST use the user_id index. */
export function byUser(userId: string, extra: Filter[] = []): Filter[] {
  return [{ column: 'user_id', op: 'eq', value: userId }, ...extra]
}
